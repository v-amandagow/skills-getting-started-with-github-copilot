import unittest
from unittest.mock import patch

import httpx

from src.app import activities, app


class UnregisterTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.activities_patch = patch.dict(
            activities,
            {"Chess Club": {"participants": ["student@example.com", "student@example.com", "other@example.com"]}},
            clear=True,
        )
        self.activities_patch.start()
        self.client = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        )

    async def asyncTearDown(self):
        await self.client.aclose()
        self.activities_patch.stop()

    async def test_unregister_removes_all_entries_and_allows_signing_up_again(self):
        response = await self.client.delete(
            "/activities/Chess%20Club/signup", params={"email": "student@example.com"}
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(activities["Chess Club"]["participants"], ["other@example.com"])

        response = await self.client.post(
            "/activities/Chess%20Club/signup", params={"email": "student@example.com"}
        )
        self.assertEqual(response.status_code, 200)

    async def test_unregister_reports_missing_activity_or_participant(self):
        response = await self.client.delete(
            "/activities/Unknown/signup", params={"email": "student@example.com"}
        )
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["detail"], "Activity not found")

        response = await self.client.delete(
            "/activities/Chess%20Club/signup", params={"email": "missing@example.com"}
        )
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["detail"], "Student not signed up for this activity")
        self.assertEqual(len(activities["Chess Club"]["participants"]), 3)

    async def test_signup_is_visible_in_next_activities_response(self):
        response = await self.client.post(
            "/activities/Chess%20Club/signup", params={"email": "new@example.com"}
        )
        self.assertEqual(response.status_code, 200)

        response = await self.client.get("/activities")
        self.assertIn("new@example.com", response.json()["Chess Club"]["participants"])
