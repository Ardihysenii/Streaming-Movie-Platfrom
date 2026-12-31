import unittest
from unittest.mock import patch

from api import account


class ProfileTests(unittest.TestCase):
    def setUp(self):
        self.user = {"id": "a", "email": "Ardi@example.org"}
        self.title = {"id": 1, "title": "One"}
        self.profiles = account._profiles({"wishlist": [self.title]}, self.user)

    def update(self, action, profile="main", **kwargs):
        account._update_profiles(self.profiles, {"action": action, "profileId": profile, **kwargs})

    def test_existing_library_stays_with_primary(self):
        self.update("create", name="Other")
        other = self.profiles[1]["id"]
        self.assertEqual(account._view(self.profiles, other)["library"]["wishlist"], [])
        self.update("save", other, library={"continueWatching": [self.title]})
        self.update("rename", other, name="Second")
        primary = account._view(self.profiles, "main")
        self.assertEqual(primary["library"]["wishlist"], [self.title])
        self.assertEqual(primary["library"]["continueWatching"], [])
        self.assertEqual(account._view(self.profiles, other)["library"]["continueWatching"], [self.title])
        self.assertNotIn("library", primary["profiles"][1])
        self.update("delete", other)
        with self.assertRaises(ValueError):
            self.update("save", other, library={"wishlist": []})

    def test_limits(self):
        with self.assertRaises(ValueError):
            self.update("delete")
        with self.assertRaises(ValueError):
            self.update("create", name=" ardi ")
        for n in range(4):
            self.update("create", name=str(n))
        with self.assertRaises(ValueError):
            self.update("create", name="Sixth")

    def test_reject_stale_tab_before_library_access(self):
        with patch.object(account, "_origin_allowed", return_value=True), \
             patch.object(account, "_read_body", return_value={"ownerId": "b"}), \
             patch.object(account, "_authenticated_user", return_value=self.user), \
             patch.object(account, "_connect") as connect, patch.object(account, "_send") as send:
            account.handler.do_PUT(object())
            self.assertEqual(send.call_args.args[1], 409)
            connect.return_value.__enter__.return_value.execute.assert_not_called()
