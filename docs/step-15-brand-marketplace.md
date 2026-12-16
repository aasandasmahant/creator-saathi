# Step 15 — Brand Campaign Marketplace

## Creator and brand workflows

1. A signed-in account creates a campaign draft with a title, description, budget in minor currency units, and ISO-style three-letter currency code.
2. The campaign owner publishes the draft. Published campaigns become discoverable to other signed-in users.
3. Creators search and filter open campaigns, inspect the declared budget, and submit one proposal per campaign.
4. Campaign owners see applications received for their own campaigns and may accept or reject a pending application.
5. Applicants see their own applications and may withdraw while the application is pending.
6. Campaign owners may pause, reopen, or close campaigns. Closed campaigns are terminal. Only draft campaigns can be deleted.

## API

- `POST /api/brands/campaigns` — create draft.
- `GET /api/brands/campaigns?q=&currency=&minBudget=&maxBudget=&page=&limit=` — discover open campaigns plus the signed-in user's own campaigns.
- `GET /api/brands/campaigns/:id` — view open campaign or own campaign.
- `PATCH /api/brands/campaigns/:id/status` — owner publish/pause/reopen/close.
- `DELETE /api/brands/campaigns/:id` — delete own draft only.
- `POST /api/brands/campaigns/:id/applications` — submit proposal.
- `GET /api/brands/applications?status=&page=&limit=` — own applications and applications received on own campaigns.
- `PATCH /api/brands/applications/:id` — owner accept/reject; applicant withdraw.

All endpoints require authentication. Campaign visibility and application actions are scoped to the signed-in user. Proposal and campaign input lengths, currency, pagination, IDs, budgets, duplicate applications and status transitions are validated. Application and campaign lifecycle changes create audit events. Application creation and decisions generate Step 14 in-app notifications when the recipient has that category enabled.

## Important commercial limitations

A campaign's budget is a declared amount only. Step 15 does not collect escrow, verify brand funds, guarantee a sponsorship, sign a contract, or transfer money. Payout processing is not part of this step. Step 16's earnings ledger is a separate workflow and must only be credited after independently verified income. Payment-provider integration, tax/KYC checks, contracts, dispute handling and production legal review remain required before real commercial transactions.

## Verification

Run the repository CI workflow. The API integration suite should cover campaign ownership, visibility, duplicate application rejection, applicant withdrawal, brand accept/reject, closed campaign behavior, notifications, and audit logging.


## Step 15 security controls

- Every `/brands` endpoint is behind the shared bearer-token authentication middleware; inactive accounts are rejected by that middleware.
- Campaign reads expose only open campaigns to other accounts and restrict paused/draft/closed campaign details to the owner.
- Campaign status transitions are an explicit state machine: draft → open; open → paused/closed; paused → open/closed. Closed campaigns are terminal.
- Campaign and application mutations are scoped to the authenticated campaign owner or applicant. A different account cannot review, withdraw, edit, or delete another account's records.
- Application inbox responses intentionally omit creator email addresses and other private account contact fields. Use the in-app messaging/contact workflow only after the relevant consent and authorization checks.
- Campaign and proposal text lengths, numeric IDs, pagination, currency codes, budgets, and budget filter ranges are validated; SQL values remain parameterized.
- A database uniqueness constraint prevents duplicate applications, including concurrent duplicate submissions.
- Notification delivery follows the recipient's Step 14 in-app preference.
- Application decisions use a pending-only conditional update to prevent repeat decisions.
- Regression tests cover authentication, applicant privacy, owner isolation, invalid state transitions, duplicate submissions and invalid budget filters.

## Security boundaries not yet provided

This step does not yet provide verified brand/KYB onboarding, legal identity checks, signed sponsorship contracts, escrow/fund verification, file uploads, off-platform contact verification, fraud scoring, dispute resolution, or a production-grade multi-instance abuse/rate-limiting service. Do not describe a brand or campaign as verified, funded, guaranteed, or legally approved. Those controls require their own implementation and operational review.
