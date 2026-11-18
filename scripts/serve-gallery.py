#!/usr/bin/env python3
import argparse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


DIST = Path(__file__).resolve().parents[1] / "dist"


class GalleryHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(DIST), **kwargs)

    def do_GET(self):
        if urlsplit(self.path).path == "/":
            self.send_response(302)
            self.send_header("Location", "/gallery/")
            self.end_headers()
            return
        super().do_GET()


def main():
    parser = argparse.ArgumentParser(description="Serve the built Prism gallery.")
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=4322)
    args = parser.parse_args()
    if not DIST.is_dir():
        parser.error("dist/ is missing; run npm run build first")

    with ThreadingHTTPServer((args.host, args.port), GalleryHandler) as server:
        print(f"Serving {DIST} on {args.host}:{args.port}; / opens /gallery/", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
