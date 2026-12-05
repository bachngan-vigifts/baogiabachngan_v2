import unittest
from collections import Counter
from lock_nov_web_dry_run import eligible_disjoint

class CoverageTest(unittest.TestCase):
    def test_disjoint_verified_lines(self):
        a=Counter([('SKU-A',1,200)])
        self.assertTrue(eligible_disjoint(a,a,{'SKU-B'}))
        self.assertFalse(eligible_disjoint(a,a,{'SKU-A'}))
        self.assertFalse(eligible_disjoint(a,Counter([('SKU-A',2,200)]),set()))
        self.assertFalse(eligible_disjoint(Counter(),Counter(),set()))
