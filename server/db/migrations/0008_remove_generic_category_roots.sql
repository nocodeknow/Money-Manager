-- Only retire the two known initial-import wrappers, never a user-created group.
CREATE TABLE __category_cleanup_guard (ok INTEGER NOT NULL CHECK (ok = 1));
--> statement-breakpoint
INSERT INTO __category_cleanup_guard SELECT CASE WHEN EXISTS (
  SELECT 1 FROM ledgers l WHERE l.id IN ('exp_root', 'inc_root') AND (
    l.parent_id IS NOT NULL OR l.archived <> 0 OR
    NOT ((l.id = 'exp_root' AND l.kind = 'expense' AND l.name = 'Expenses') OR
         (l.id = 'inc_root' AND l.kind = 'income' AND l.name = 'Income')) OR
    EXISTS (SELECT 1 FROM journal_lines j WHERE j.ledger_id = l.id) OR
    EXISTS (SELECT 1 FROM transactions t WHERE t.account_id = l.id OR t.to_account_id = l.id)
  )
) OR EXISTS (
  SELECT 1 FROM ledgers child JOIN ledgers sibling ON child.kind = sibling.kind
    AND lower(child.name) = lower(sibling.name) AND child.id <> sibling.id
  WHERE child.parent_id IN ('exp_root', 'inc_root') AND sibling.parent_id IS NULL
    AND sibling.id NOT IN ('exp_root', 'inc_root')
) THEN 0 ELSE 1 END;
--> statement-breakpoint
UPDATE ledgers SET parent_id = NULL WHERE parent_id IN ('exp_root', 'inc_root');
--> statement-breakpoint
DELETE FROM ledgers WHERE id IN ('exp_root', 'inc_root');
--> statement-breakpoint
DROP TABLE __category_cleanup_guard;
--> statement-breakpoint
CREATE TRIGGER category_parent_without_entries_insert
BEFORE INSERT ON ledgers WHEN NEW.parent_id IS NOT NULL
BEGIN
  SELECT CASE WHEN EXISTS (SELECT 1 FROM journal_lines WHERE ledger_id = NEW.parent_id)
    THEN RAISE(ABORT, 'A category with entries cannot become a parent') END;
END;
--> statement-breakpoint
CREATE TRIGGER category_parent_without_entries_update
BEFORE UPDATE OF parent_id ON ledgers WHEN NEW.parent_id IS NOT NULL AND NEW.parent_id IS NOT OLD.parent_id
BEGIN
  SELECT CASE WHEN EXISTS (SELECT 1 FROM journal_lines WHERE ledger_id = NEW.parent_id)
    THEN RAISE(ABORT, 'A category with entries cannot become a parent') END;
END;
--> statement-breakpoint
CREATE TRIGGER transaction_post_leaf_categories
BEFORE UPDATE OF posted ON transactions WHEN NEW.posted = 1 AND OLD.posted = 0
BEGIN
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM journal_lines j JOIN ledgers category ON category.id = j.ledger_id
    WHERE j.transaction_id = NEW.id AND category.kind IN ('expense', 'income')
      AND EXISTS (SELECT 1 FROM ledgers child WHERE child.parent_id = category.id)
  ) THEN RAISE(ABORT, 'Only leaf categories accept transaction entries') END;
END;
