-- The tax that a client withholds settles the account, but it never comes in as money. `paid_cents` includes it.
ALTER TABLE receivables ADD COLUMN withheld_cents bigint NOT NULL DEFAULT 0, ADD CHECK (withheld_cents BETWEEN 0 AND paid_cents);
--> statement-breakpoint
ALTER TABLE receivable_payments ADD COLUMN withheld_cents bigint NOT NULL DEFAULT 0 CHECK (withheld_cents >= 0);
