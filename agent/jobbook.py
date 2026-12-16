"""
Frontage's record of the jobs it hands to specialist agents, and of the designer's proof-page allowance.

A result is accepted only from the specialist the job was sent to, only once per stage, and a terminal
update (ready or failed) only once per job; a proof page that was not made is given back at most once.
Job ids are random (128 bits), so they cannot be guessed. Pure functions over a key-value store with
get/set (ctx.storage in the agent, a dict in the tests).
"""

import time
from typing import Optional
from uuid import uuid4


def new_id(prefix: str) -> str:
    return f"{prefix}-{uuid4().hex}"


def key(job_id: str) -> str:
    return f"job:{job_id}"


def record(store, job_id: str, *, user: str, session: Optional[str], kind: str, specialist: str, req: dict, extra: Optional[dict] = None) -> dict:
    job = {"user": user, "session": session, "to": kind, "expect_from": specialist, "req": req, "sent": time.time(), "tries": 1, "done": False}
    job.update(extra or {})
    store.set(key(job_id), job)
    return job


def accept(store, job_id: str, sender: str, stage: str = "result") -> Optional[dict]:
    """The job's record if this message may act on it, else None.
    stage: "result" (leads, audit: one answer), "started", "progress", "ready" or "failed" (studio updates)."""
    job = store.get(key(job_id)) if job_id else None
    if not job or not sender or sender != job.get("expect_from"):
        return None
    if stage == "result":
        if job.get("done"):
            return None
        job["done"] = True
    elif stage == "started":
        if job.get("started") or job.get("terminal"):
            return None
        job["started"] = True
        job["done"] = True
    elif stage == "progress":
        if job.get("terminal") or job.get("preview_sent"):
            return None
        job["preview_sent"] = True
    elif stage in ("ready", "failed"):
        if job.get("terminal"):
            return None
        job["terminal"] = stage
        job["done"] = True
    else:
        return None
    store.set(key(job_id), job)
    return job


# ---------- the designer's proof pages ----------

def pitches_left(account: dict, free_total: int) -> tuple:
    """(free left, paid credits left)"""
    return max(0, free_total - int(account.get("free_used", 0))), int(account.get("credits", 0))


def take_pitch(account: dict, free_total: int) -> Optional[str]:
    free, paid = pitches_left(account, free_total)
    if free > 0:
        account["free_used"] = int(account.get("free_used", 0)) + 1
        return "free"
    if paid > 0:
        account["credits"] = paid - 1
        return "credit"
    return None


def refund_once(store, job_id: str, account: dict) -> bool:
    """Give back the page a job was charged, once. The caller saves the account."""
    job = store.get(key(job_id))
    if not job or job.get("refunded") or job.get("charged") not in ("free", "credit"):
        return False
    if job["charged"] == "free":
        account["free_used"] = max(0, int(account.get("free_used", 0)) - 1)
    else:
        account["credits"] = int(account.get("credits", 0)) + 1
    job["refunded"] = True
    store.set(key(job_id), job)
    return True
