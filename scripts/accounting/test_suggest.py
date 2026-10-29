"""Run: python3 -m unittest discover -s scripts/accounting -p 'test_*.py'."""
import unittest
from suggest import suggest


class SuggestionsTest(unittest.TestCase):
    def setUp(self):
        self.ledgers = {
            'bank': {'id': 'bank', 'name': 'Bank', 'kind': 'asset', 'archived': 0, 'parent_id': None},
            'diet': {'id': 'diet', 'name': 'Diet', 'kind': 'expense', 'archived': 0, 'parent_id': None},
            'mom': {'id': 'mom', 'name': 'Mom', 'kind': 'person', 'archived': 0, 'parent_id': None},
        }
        self.entry = {'date': '2026-10-29', 'account': 'Bank', 'direction': 'debit', 'narration': 'Oats', 'amount': 123.45}

    def tx(self, number, target='diet', direction='debit', date='2026-10-01'):
        return {'id': str(number), 'date': date, 'description': 'Oats', 'lines': [
            {'ledger_id': 'bank', 'debit_paise': 100 if direction == 'credit' else 0, 'credit_paise': 100 if direction == 'debit' else 0},
            {'ledger_id': target, 'debit_paise': 100 if direction == 'debit' else 0, 'credit_paise': 100 if direction == 'credit' else 0}]}

    def test_bank_debit_credits_asset_and_balances(self):
        result = suggest(self.entry, self.ledgers, [self.tx(i) for i in range(3)])
        self.assertEqual(result['confidence'], 'high')
        self.assertEqual(result['proposed_lines'][0]['credit_paise'], 12345)
        self.assertEqual(sum(x['debit_paise'] - x['credit_paise'] for x in result['proposed_lines']), 0)

    def test_refund_direction_does_not_learn_spend(self):
        self.entry['direction'] = 'credit'
        self.assertEqual(suggest(self.entry, self.ledgers, [self.tx(1)])['status'], 'needs_context')
        result = suggest(self.entry, self.ledgers, [self.tx(2, direction='credit')])
        self.assertEqual(result['proposed_lines'][0]['debit_paise'], 12345)
        self.assertEqual(result['proposed_lines'][1]['credit_paise'], 12345)

    def test_conflicting_beneficiaries_do_not_propose(self):
        result = suggest(self.entry, self.ledgers, [self.tx(1), self.tx(2, 'mom')])
        self.assertIsNone(result['proposed_lines'])
        self.assertEqual(len(result['candidates']), 2)

    def test_split_does_not_copy_allocations(self):
        tx = self.tx(1)
        tx['lines'].append({'ledger_id': 'mom', 'debit_paise': 50, 'credit_paise': 0})
        tx['lines'][1]['debit_paise'] = 50
        self.assertIsNone(suggest(self.entry, self.ledgers, [tx])['proposed_lines'])

    def test_generic_same_day_future_and_archived(self):
        self.assertEqual(suggest(self.entry, self.ledgers, [self.tx(1, date='2026-10-29'), self.tx(2, date='2026-10-30')])['status'], 'needs_context')
        self.ledgers['diet']['archived'] = 1
        self.assertIsNone(suggest(self.entry, self.ledgers, [self.tx(1)])['proposed_lines'])
        self.entry['narration'] = 'Wallet spend'
        self.assertEqual(suggest(self.entry, self.ledgers, [self.tx(1)])['status'], 'needs_context')

    def test_fuzzy_match_is_evidence_only(self):
        self.entry['narration'] = 'Oatss'
        result = suggest(self.entry, self.ledgers, [self.tx(1)])
        self.assertEqual(result['confidence'], 'low')
        self.assertIsNone(result['proposed_lines'])


if __name__ == '__main__':
    unittest.main()
