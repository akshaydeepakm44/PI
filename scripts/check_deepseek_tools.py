"""
Live endpoint check for DeepSeek search and fetch endpoints.
Reads DEEPSEEK_API_KEY and DEEPSEEK_BASE_URL from the environment.
Prints ONLY status codes, result counts, content length, elapsed seconds,
and (on error) the error message and API docs reference. Never prints keys.
"""
import os
import sys
import time
import httpx

DOC_URL = "https://api-docs.deepseek.com/"


def main() -> int:
    api_key = (os.getenv("DEEPSEEK_API_KEY") or "").strip()
    if not api_key:
        print("DEEPSEEK_API_KEY is not set in environment.")
        return 1

    base = (os.getenv("DEEPSEEK_BASE_URL") or "https://api.deepseek.com").rstrip("/")
    search_url = f"{base}/tools/search" if base.endswith("/v1") else f"{base}/v1/tools/search"
    fetch_url = f"{base}/tools/fetch" if base.endswith("/v1") else f"{base}/v1/tools/fetch"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }

    with httpx.Client(timeout=20.0) as client:
        # 1. Search check
        t0 = time.perf_counter()
        try:
            r_search = client.post(
                search_url,
                headers=headers,
                json={
                    "query": "MVV GV The Grand Madhurawada Visakhapatnam",
                    "count": 3,
                    "need_content": False,
                },
            )
            elapsed_s = round(time.perf_counter() - t0, 3)
            if r_search.status_code == 200:
                data = r_search.json()
                items = data.get("results") or data.get("data") or []
                print(f"search: status={r_search.status_code} results={len(items)} elapsed={elapsed_s}s")
            else:
                err_msg = r_search.text[:200].replace("\n", " ")
                print(f"search: status={r_search.status_code} results=0 elapsed={elapsed_s}s error={err_msg} docs={DOC_URL}")
        except Exception as exc:
            elapsed_s = round(time.perf_counter() - t0, 3)
            print(f"search: status=error results=0 elapsed={elapsed_s}s error={type(exc).__name__} docs={DOC_URL}")

        # 2. Fetch check (URL on domain marked allow or public example)
        target_fetch_url = sys.argv[1] if len(sys.argv) > 1 else "https://en.wikipedia.org/wiki/Visakhapatnam"
        t1 = time.perf_counter()
        try:
            r_fetch = client.post(
                fetch_url,
                headers=headers,
                json={"url": target_fetch_url},
            )
            elapsed_f = round(time.perf_counter() - t1, 3)
            if r_fetch.status_code == 200:
                data = r_fetch.json()
                content = data.get("content") or data.get("text") or data.get("html") or ""
                print(f"fetch: status={r_fetch.status_code} content_length={len(content)} elapsed={elapsed_f}s")
            else:
                err_msg = r_fetch.text[:200].replace("\n", " ")
                print(f"fetch: status={r_fetch.status_code} content_length=0 elapsed={elapsed_f}s error={err_msg} docs={DOC_URL}")
        except Exception as exc:
            elapsed_f = round(time.perf_counter() - t1, 3)
            print(f"fetch: status=error content_length=0 elapsed={elapsed_f}s error={type(exc).__name__} docs={DOC_URL}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
