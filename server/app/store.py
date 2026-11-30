"""작업 상태 저장소.

- UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN 이 있으면 Upstash Redis(REST)에 저장한다.
  서버가 재시작해도 팩·작업 기록이 남는다.
- 없으면 메모리에 저장한다(로컬 개발·시험용). 재시작하면 사라진다.
추가 라이브러리 없이 표준 urllib 만 쓴다.
"""
import json
import os
import threading
import time
import urllib.request


class MemoryStore:
    kind = "memory"

    def __init__(self):
        self._d = {}
        self._lock = threading.Lock()

    def get(self, key):
        with self._lock:
            v = self._d.get(key)
            if not v:
                return None
            exp, data = v
            if exp and exp < time.time():
                self._d.pop(key, None)
                return None
            return json.loads(data)

    def set(self, key, value, ttl):
        with self._lock:
            self._d[key] = (time.time() + ttl if ttl else None, json.dumps(value, ensure_ascii=False))

    def delete(self, key):
        with self._lock:
            self._d.pop(key, None)

    def keys(self, prefix):
        with self._lock:
            return [k for k in list(self._d) if k.startswith(prefix)]


class UpstashStore:
    kind = "redis"

    def __init__(self, url, token):
        self.url = url.rstrip("/")
        self.token = token

    def _cmd(self, *args):
        req = urllib.request.Request(self.url, data=json.dumps(list(args)).encode(),
                                     headers={"Authorization": f"Bearer {self.token}", "Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=8) as r:
            body = json.loads(r.read())
        if "error" in body:
            raise RuntimeError(f"Redis 오류: {body['error']}")
        return body.get("result")

    def get(self, key):
        v = self._cmd("GET", key)
        return json.loads(v) if v else None

    def set(self, key, value, ttl):
        self._cmd("SET", key, json.dumps(value, ensure_ascii=False), "EX", int(ttl))

    def delete(self, key):
        self._cmd("DEL", key)

    def keys(self, prefix):
        out, cursor = [], "0"
        while True:
            cursor, batch = self._cmd("SCAN", cursor, "MATCH", f"{prefix}*", "COUNT", "200")
            out += batch
            if str(cursor) == "0":
                return out

    def ping(self):
        return self._cmd("PING") == "PONG"


def make_store():
    url, token = os.getenv("UPSTASH_REDIS_REST_URL"), os.getenv("UPSTASH_REDIS_REST_TOKEN")
    if url and token:
        return UpstashStore(url, token)
    return MemoryStore()
