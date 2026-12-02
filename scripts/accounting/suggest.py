#!/usr/bin/env python3
"""Read-only ledger retrieval. Outputs review suggestions, never posts transactions."""
import argparse
import collections
import datetime
from decimal import Decimal, InvalidOperation
import difflib
import json
from pathlib import Path
import re
import sqlite3
import unicodedata

ROOT = Path(__file__).resolve().parents[2]
GENERIC = {'', 'uncategorized booking', 'unknown', 'transfer', 'payment', 'wallet spend',
           'wallet load', 'debit card refund', 'refund', 'gift card', 'gc', 'income'}


def normalize(value):
    return ' '.join(re.sub(r'[^\w\s]', ' ', unicodedata.normalize('NFKC', value).casefold()).split())


def load(db):
    # One consistent read transaction, including the live WAL. No database writes.
    con = sqlite3.connect(Path(db).resolve().as_uri() + '?mode=ro', uri=True)
    try:
        con.row_factory = sqlite3.Row
        con.execute('PRAGMA query_only=ON')
        con.execute('BEGIN')
        ledgers = {r['id']: dict(r) for r in con.execute('SELECT * FROM ledgers')}
        lines = collections.defaultdict(list)
        for row in con.execute('SELECT * FROM journal_lines ORDER BY position'):
            lines[row['transaction_id']].append(dict(row))
        transactions = [dict(r) for r in con.execute('SELECT * FROM transactions WHERE posted=1 ORDER BY date,id')]
        for tx in transactions:
            tx['lines'] = lines[tx['id']]
        history = dict(con.execute('SELECT action,count(*) FROM transaction_history GROUP BY action'))
        return ledgers, transactions, history
    finally:
        con.close()


def examples(transactions, account, direction):
    for tx in transactions:
        for line in tx['lines']:
            if line['ledger_id'] != account:
                continue
            # Bank alert debit is a CREDIT to the asset in the journal.
            value = line['credit_paise'] if direction == 'debit' else line['debit_paise']
            if value:
                yield tx, value, [x for x in tx['lines'] if x['ledger_id'] != account]


def signature(lines):
    return tuple(sorted((x['ledger_id'], 'debit' if x['debit_paise'] else 'credit') for x in lines))


def active(ledger_id, ledgers):
    seen = set()
    while ledger_id:
        if ledger_id in seen or ledger_id not in ledgers or ledgers[ledger_id]['archived']:
            return False
        seen.add(ledger_id)
        ledger_id = ledgers[ledger_id]['parent_id']
    return True


def suggest(entry, ledgers, transactions):
    if not isinstance(entry, dict):
        raise ValueError('Entry must be a JSON object')
    required = {'date', 'account', 'direction', 'narration'}
    if not required <= entry.keys() or entry['direction'] not in ('debit', 'credit'):
        raise ValueError('Entry needs date, account, narration and debit/credit direction')
    if not all(isinstance(entry[k], str) for k in required):
        raise ValueError('Entry date, account, direction and narration must be strings')
    if 'amount' in entry and entry['amount'] is not None:
        if isinstance(entry['amount'], bool):
            raise ValueError('Entry amount must be numeric')
        try:
            Decimal(str(entry['amount']))
        except InvalidOperation as exc:
            raise ValueError('Entry amount must be a valid decimal') from exc
    datetime.date.fromisoformat(entry['date'])
    accounts = [x for x in ledgers.values() if x['kind'] == 'asset' and x['name'] == entry['account'] and active(x['id'], ledgers)]
    if len(accounts) != 1:
        raise ValueError('Account must resolve to one exact active asset name')
    account = accounts[0]['id']
    text = normalize(entry['narration'])
    result = {'entry': entry, 'status': 'needs_context', 'confidence': 'none',
              'reason': 'No usable historical narration match.', 'proposed_lines': None, 'candidates': []}
    if text in GENERIC:
        result['reason'] = 'Generic narration: obtain merchant, beneficiary, order or original-payment evidence.'
        return result
    pool = list(examples([t for t in transactions if t['date'] < entry['date']], account, entry['direction']))
    exact = [x for x in pool if normalize(x[0]['description']) == text]
    matches = exact or sorted(
        [x for x in pool if normalize(x[0]['description']) not in GENERIC and
         difflib.SequenceMatcher(None, text, normalize(x[0]['description'])).ratio() >= .65],
        key=lambda x: difflib.SequenceMatcher(None, text, normalize(x[0]['description'])).ratio(), reverse=True)[:8]
    if not matches:
        return result
    groups = collections.defaultdict(list)
    for tx, amount, other in matches:
        groups[signature(other)].append((tx, amount, other))
    for sig, rows in sorted(groups.items(), key=lambda item: (-len(item[1]), item[0])):
        result['candidates'].append({
            'other_side': [{'ledger_id': lid, 'name': ledgers[lid]['name'], 'side': side,
                            'active': active(lid, ledgers)} for lid, side in sig],
            'support': len(rows),
            'evidence': [{'transaction_id': t['id'], 'date': t['date'], 'description': t['description'],
                          'account_amount_paise': amount, 'lines': t['lines']} for t, amount, _ in rows[-5:]]})
    safe = len(groups) == 1 and len(next(iter(groups))) == 1 and all(active(lid, ledgers) for sig in groups for lid, _ in sig)
    result['status'] = 'review_required'
    result['confidence'] = 'low'
    result['reason'] = 'Similar descriptions only; candidates are retrieval evidence, not verified merchant aliases.'
    if exact:
        result['reason'] = 'Exact description history for the same account and alert direction.'
        result['confidence'] = 'medium' if safe else 'low'
    if safe and len(exact) >= 3 and max(x[0]['date'] for x in exact) >= (datetime.date.fromisoformat(entry['date']) - datetime.timedelta(days=90)).isoformat():
        result['confidence'] = 'high'
    if safe and exact and entry.get('amount') is not None:
        amount = Decimal(str(entry['amount'])) * 100
        if not amount.is_finite() or amount <= 0 or amount != amount.to_integral_value():
            raise ValueError('Amount must be positive rupees with at most two decimals')
        amount = int(amount)
        lid, side = next(iter(groups))[0]
        # Reject structurally impossible historical shapes.
        if side == ('debit' if entry['direction'] == 'debit' else 'credit'):
            result['proposed_lines'] = [
                {'ledger_id': account, 'debit_paise': amount if entry['direction'] == 'credit' else 0,
                 'credit_paise': amount if entry['direction'] == 'debit' else 0},
                {'ledger_id': lid, 'debit_paise': amount if side == 'debit' else 0,
                 'credit_paise': amount if side == 'credit' else 0}]
    if not safe:
        result['reason'] += ' Conflicting accounts, split allocations or archived targets require context; no amounts inferred.'
    return result


def report(ledgers, transactions, history):
    span = f', {transactions[0]["date"]} to {transactions[-1]["date"]}' if transactions else ''
    out = ['# Private accounting evidence', '',
           f'Generated from {len(transactions)} current posted transactions{span}.',
           f'History events: {json.dumps(history)}. Current posted lines are labels; audit events are not extra training examples.',
           '', '## Current ledger IDs', '', '| Name | ID | Kind | Archived |', '| --- | --- | --- | --- |']
    for row in ledgers.values():
        out.append(f'| {row["name"]} | `{row["id"]}` | {row["kind"]} | {bool(row["archived"])} |')
    out += ['', '## Repeated exact descriptions', '',
            'These are observations, not permanent rules. Grouped by source asset, bank direction and normalized description. Conflicts and splits are retained.', '']
    groups = collections.defaultdict(list)
    for ledger in ledgers.values():
        if ledger['kind'] != 'asset':
            continue
        for direction in ('debit', 'credit'):
            for tx, amount, other in examples(transactions, ledger['id'], direction):
                text = normalize(tx['description'])
                if text not in GENERIC:
                    groups[(ledger['name'], direction, text)].append((tx, signature(other)))
    for (account, direction, text), rows in sorted(groups.items()):
        if len(rows) < 2:
            continue
        counts = collections.Counter(sig for _, sig in rows)
        targets = '; '.join(f'{", ".join(ledgers[lid]["name"] + " " + side for lid, side in sig)} ({n})' for sig, n in counts.items())
        out.append(f'- {account} / {direction} / **{text}**: {targets}. Evidence: ' + ', '.join('`' + t['id'] + '`' for t, _ in rows[-3:]))
    return '\n'.join(out) + '\n'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--db', default=str(ROOT / 'data/ledger.sqlite'))
    parser.add_argument('--input', type=Path, help='Existing inbox JSON schema; reads only')
    parser.add_argument('--report', action='store_true', help='Print private markdown evidence')
    args = parser.parse_args()
    ledgers, transactions, history = load(args.db)
    if args.report:
        print(report(ledgers, transactions, history))
    elif args.input:
        payload = json.loads(args.input.read_text())
        if payload.get('version') != 1 or not isinstance(payload.get('entries'), list):
            raise ValueError('Expected version 1 inbox envelope')
        print(json.dumps({'version': 1, 'mode': 'suggestions_only',
                          'suggestions': [suggest(e, ledgers, transactions) for e in payload['entries']]}, indent=2))
    else:
        parser.error('Choose --report or --input')


if __name__ == '__main__':
    main()
