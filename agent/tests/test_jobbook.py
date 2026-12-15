"""
Frontage's job record: results only from the specialist the job went to, once; refunds at most once.
Run from app/agent:  python -m unittest discover -s tests
"""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import jobbook  # noqa: E402

STUDIO = "agent1qstudio"
SCOUT = "agent1qscout"
STRANGER = "agent1qstranger"


class Storage(dict):
    def set(self, k, v):
        self[k] = v


def new_job(store, kind="studio", specialist=STUDIO, charged="free"):
    job_id = jobbook.new_id(kind)
    jobbook.record(store, job_id, user="agent1quser", session=None, kind=kind, specialist=specialist, req={}, extra={"charged": charged})
    return job_id


class Jobs(unittest.TestCase):
    def test_ids_are_random_and_long(self):
        a, b = jobbook.new_id("studio"), jobbook.new_id("studio")
        self.assertNotEqual(a, b)
        self.assertGreaterEqual(len(a.split("-", 1)[1]), 32)

    def test_wrong_sender_is_ignored(self):
        store = Storage()
        job = new_job(store, "scout", SCOUT)
        self.assertIsNone(jobbook.accept(store, job, STRANGER))
        self.assertIsNone(jobbook.accept(store, job, STUDIO))  # another of our agents, but not this job's
        self.assertIsNotNone(jobbook.accept(store, job, SCOUT))

    def test_unknown_job_is_ignored(self):
        self.assertIsNone(jobbook.accept(Storage(), "studio-" + "0" * 32, STUDIO, "ready"))
        self.assertIsNone(jobbook.accept(Storage(), "", STUDIO))

    def test_one_result_per_job(self):
        store = Storage()
        job = new_job(store, "scout", SCOUT)
        self.assertIsNotNone(jobbook.accept(store, job, SCOUT))
        self.assertIsNone(jobbook.accept(store, job, SCOUT))

    def test_studio_stages(self):
        store = Storage()
        job = new_job(store)
        self.assertIsNotNone(jobbook.accept(store, job, STUDIO, "started"))
        self.assertIsNone(jobbook.accept(store, job, STUDIO, "started"))
        self.assertIsNotNone(jobbook.accept(store, job, STUDIO, "ready"))
        # a repeat terminal update, or a "failed" after "ready", does nothing
        self.assertIsNone(jobbook.accept(store, job, STUDIO, "ready"))
        self.assertIsNone(jobbook.accept(store, job, STUDIO, "failed"))
        self.assertIsNone(jobbook.accept(store, job, STUDIO, "started"))
        self.assertIsNone(jobbook.accept(store, job, STUDIO, "bogus"))

    def test_progress_is_repeatable_until_the_end(self):
        store = Storage()
        job = new_job(store)
        jobbook.accept(store, job, STUDIO, "started")
        self.assertIsNotNone(jobbook.accept(store, job, STUDIO, "progress"))
        self.assertIsNotNone(jobbook.accept(store, job, STUDIO, "progress"))
        self.assertIsNone(jobbook.accept(store, job, STRANGER, "progress"))
        jobbook.accept(store, job, STUDIO, "ready")
        self.assertIsNone(jobbook.accept(store, job, STUDIO, "progress"))

    def test_refund_at_most_once(self):
        store = Storage()
        account = {}
        self.assertEqual(jobbook.take_pitch(account, 3), "free")
        job = new_job(store, charged="free")
        self.assertTrue(jobbook.refund_once(store, job, account))
        self.assertFalse(jobbook.refund_once(store, job, account))
        self.assertEqual(account["free_used"], 0)

    def test_repeated_failed_updates_refund_once(self):
        store = Storage()
        account = {"free_used": 3, "credits": 2}
        job = new_job(store, charged="credit")
        refunds = 0
        for _ in range(5):
            if jobbook.accept(store, job, STUDIO, "failed") and jobbook.refund_once(store, job, account):
                refunds += 1
        self.assertEqual(refunds, 1)
        self.assertEqual(account["credits"], 3)

    def test_allowance(self):
        account = {}
        took = [jobbook.take_pitch(account, 2) for _ in range(3)]
        self.assertEqual(took, ["free", "free", None])
        account["credits"] = 1
        self.assertEqual(jobbook.take_pitch(account, 2), "credit")
        self.assertIsNone(jobbook.take_pitch(account, 2))
        self.assertEqual(jobbook.pitches_left(account, 2), (0, 0))


if __name__ == "__main__":
    unittest.main()
