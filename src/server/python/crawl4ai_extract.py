#!/usr/bin/env python3
"""
Crawl4AI webpage extraction worker for Mark't Down (`web_adapter`).
Uses AsyncWebCrawler with PruningContentFilterLXML and DefaultMarkdownGenerator
to strip navigation menus, ads, scripts, and footers while preserving headings,
lists, tables, and content image references.
Outputs JSON on stdout; diagnostics go to stderr.
"""

import argparse
import asyncio
import io
import ipaddress
import json
import os
import re
import socket
import sys
import urllib.parse
from typing import Dict, List, Optional

os.environ.setdefault("CRAWL4AI_NO_CLOUD_NOTICE", "1")


def is_safe_public_url(url: str) -> bool:
    try:
        parsed = urllib.parse.urlparse(url)
        if parsed.scheme not in ("http", "https") or not parsed.hostname:
            return False
        host = parsed.hostname.lower()
        if host in ("localhost", "localhost.localdomain") or host.endswith(".local"):
            return False
        try:
            ip_obj = ipaddress.ip_address(host)
            if (
                ip_obj.is_private
                or ip_obj.is_loopback
                or ip_obj.is_link_local
                or ip_obj.is_reserved
                or ip_obj.is_multicast
            ):
                return False
        except ValueError:
            infos = socket.getaddrinfo(host, None)
            for info in infos:
                addr = info[4][0]
                ip_obj = ipaddress.ip_address(addr)
                if (
                    ip_obj.is_private
                    or ip_obj.is_loopback
                    or ip_obj.is_link_local
                    or ip_obj.is_reserved
                    or ip_obj.is_multicast
                ):
                    return False
        return True
    except Exception:
        return False


def should_skip_image_url(url: str) -> bool:
    lower = url.lower()
    if not (lower.startswith("http://") or lower.startswith("https://")):
        return True
    if any(
        token in lower
        for token in (
            "favicon",
            "1x1",
            "pixel",
            "tracking",
            "beacon",
            "doubleclick",
            "googlesyndication",
            "analytics",
            "spacer.gif",
            "blank.gif",
            ".svg",
            ".ico",
        )
    ):
        return True
    return False


async def download_and_convert_images(
    candidate_urls: List[str],
    images_dir: str,
    alt_map: Dict[str, str],
    max_images: int = 16,
) -> Dict[str, dict]:
    import httpx
    from PIL import Image

    downloaded: Dict[str, dict] = {}
    os.makedirs(images_dir, exist_ok=True)

    async with httpx.AsyncClient(
        timeout=12.0,
        follow_redirects=True,
        headers={"User-Agent": "MarktDown-ContentExtractor/1.0"},
    ) as client:
        index = 0
        for img_url in candidate_urls:
            if len(downloaded) >= max_images:
                break
            if img_url in downloaded or should_skip_image_url(img_url):
                continue
            if not is_safe_public_url(img_url):
                continue

            try:
                resp = await client.get(img_url)
                if resp.status_code != 200:
                    continue
                content_type = (resp.headers.get("content-type") or "").lower()
                if "svg" in content_type or "html" in content_type:
                    continue
                data = resp.content
                if len(data) < 1200 or len(data) > 10 * 1024 * 1024:
                    continue

                with Image.open(io.BytesIO(data)) as pil_img:
                    width, height = pil_img.size
                    if width < 64 or height < 64:
                        continue
                    if pil_img.mode not in ("RGB", "RGBA"):
                        pil_img = pil_img.convert("RGBA")
                    out_path = os.path.join(images_dir, f"raw_{index:03d}.png")
                    pil_img.save(out_path, format="PNG")

                token = f"{{{{IMG_{index}}}}}"
                downloaded[img_url] = {
                    "token": token,
                    "filePath": out_path,
                    "sourceUrl": img_url,
                    "alt": alt_map.get(img_url, ""),
                }
                index += 1
            except Exception:
                continue

    return downloaded


def replace_markdown_images_with_tokens(
    markdown_text: str,
    downloaded_map: Dict[str, dict],
) -> tuple[str, List[dict]]:
    ordered_images: List[dict] = []
    seen_tokens = set()

    pattern = re.compile(r'!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)')

    def replacer(match: re.Match) -> str:
        url = match.group(2).strip()
        entry = downloaded_map.get(url)
        if not entry:
            # Remove unverified/tracking/icon image markdown links cleanly
            return ""
        if entry["token"] not in seen_tokens:
            seen_tokens.add(entry["token"])
            ordered_images.append(entry)
        return entry["token"]

    updated = pattern.sub(replacer, markdown_text)

    # Append any valid media images discovered by Crawl4AI that weren't inline
    for entry in downloaded_map.values():
        if entry["token"] not in seen_tokens:
            seen_tokens.add(entry["token"])
            ordered_images.append(entry)
            updated = f"{updated.rstrip()}\n\n{entry['token']}\n"

    updated = re.sub(r"\n{3,}", "\n\n", updated).strip()
    return updated, ordered_images


async def crawl_page(url: str, images_dir: str) -> dict:
    from crawl4ai import (
        AsyncWebCrawler,
        BrowserConfig,
        CrawlerRunConfig,
        DefaultMarkdownGenerator,
        HTTPCrawlerConfig,
        PruningContentFilterLXML,
    )
    from crawl4ai.async_crawler_strategy import AsyncHTTPCrawlerStrategy

    content_filter = PruningContentFilterLXML(
        threshold=0.42,
        threshold_type="dynamic",
        min_word_threshold=5,
    )
    markdown_generator = DefaultMarkdownGenerator(
        content_filter=content_filter,
        options={
            "ignore_links": False,
            "ignore_images": False,
            "escape_html": True,
        },
    )
    run_config = CrawlerRunConfig(
        markdown_generator=markdown_generator,
        excluded_tags=["nav", "footer", "aside", "script", "style", "noscript", "form"],
        remove_overlay_elements=True,
        verbose=False,
    )

    result = None

    # Use AsyncHTTPCrawlerStrategy first for reliable, fast extraction; if content is
    # sparse and Chromium headless shell is available, retry with headless browser.
    http_strategy = AsyncHTTPCrawlerStrategy(browser_config=HTTPCrawlerConfig())
    async with AsyncWebCrawler(crawler_strategy=http_strategy, verbose=False) as crawler:
        result = await crawler.arun(url=url, config=run_config)

    raw_md = ""
    if result and result.success and result.markdown:
        raw_md = (result.markdown.fit_markdown or result.markdown.raw_markdown or "").strip()

    if len(raw_md) < 120:
        chrome_bin = "/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell"
        if os.path.isfile(chrome_bin):
            try:
                browser_cfg = BrowserConfig(
                    headless=True,
                    verbose=False,
                    extra_args=["--no-sandbox", "--disable-dev-shm-usage"],
                )
                async with AsyncWebCrawler(config=browser_cfg, verbose=False) as crawler:
                    pw_res = await crawler.arun(url=url, config=run_config)
                    if pw_res and pw_res.success and pw_res.markdown:
                        pw_md = (pw_res.markdown.fit_markdown or pw_res.markdown.raw_markdown or "").strip()
                        if len(pw_md) > len(raw_md):
                            result = pw_res
                            raw_md = pw_md
            except Exception as exc:
                sys.stderr.write(f"[crawl4ai_extract] Headless fallback skipped: {exc}\n")

    if not result or not result.success:
        error_msg = getattr(result, "error_message", None) or "Failed to crawl target URL."
        raise RuntimeError(error_msg)

    metadata = getattr(result, "metadata", None) or {}
    title = (metadata.get("title") or "").strip()
    if not raw_md:
        raw_md = (getattr(result.markdown, "raw_markdown", "") or "").strip()

    # Collect inline image URLs in reading order + Crawl4AI media images
    alt_map: Dict[str, str] = {}
    ordered_urls: List[str] = []
    for match in re.finditer(r'!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)', raw_md):
        alt_text = match.group(1).strip()
        img_url = urllib.parse.urljoin(url, match.group(2).strip())
        if img_url not in alt_map:
            alt_map[img_url] = alt_text
            ordered_urls.append(img_url)
        # Normalize relative URL in markdown to absolute so replacer matches
        if img_url != match.group(2).strip():
            raw_md = raw_md.replace(f"]({match.group(2).strip()}", f"]({img_url}")

    media = getattr(result, "media", None) or {}
    for item in media.get("images", []) or []:
        src = (item.get("src") or "").strip()
        if not src:
            continue
        abs_src = urllib.parse.urljoin(url, src)
        if abs_src not in alt_map:
            alt_map[abs_src] = (item.get("alt") or "").strip()
            ordered_urls.append(abs_src)

    downloaded_map = await download_and_convert_images(ordered_urls, images_dir, alt_map)
    final_md, ordered_images = replace_markdown_images_with_tokens(raw_md, downloaded_map)

    if title and not re.match(r"^#\s+", final_md):
        final_md = f"# {title}\n\n{final_md}".strip()
    elif not title:
        h1_match = re.search(r"^#\s+(.+)$", final_md, flags=re.MULTILINE)
        title = h1_match.group(1).strip() if h1_match else urllib.parse.urlparse(url).hostname or "Webpage"

    return {
        "title": title,
        "url": url,
        "markdown": final_md,
        "images": ordered_images,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Extract clean Markdown and images via Crawl4AI.")
    parser.add_argument("--url", required=True)
    parser.add_argument("--images-dir", required=True)
    args = parser.parse_args()

    if not is_safe_public_url(args.url):
        sys.stderr.write("Blocked unsafe or non-public URL.\n")
        return 2

    import contextlib

    real_stdout = sys.stdout
    try:
        with contextlib.redirect_stdout(sys.stderr):
            payload = asyncio.run(crawl_page(args.url, args.images_dir))
        real_stdout.write(json.dumps(payload, ensure_ascii=False))
        real_stdout.flush()
        return 0
    except Exception as exc:
        sys.stderr.write(f"Crawl4AI extraction failed: {exc}\n")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
