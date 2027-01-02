# Telecharge safety and validation

The scheduled workflow is validation-only unless the repository variable
`TELECHARGE_LIVE_ENABLED` is explicitly set to `true`. A manual workflow
dispatch defaults to dry run. Validation does not open a browser, call the
provider, or write history. It validates configured fields and show quantities;
it does not verify account passwords, secret uniqueness or eligibility.

Live processing requires the existing private history repository, token and
stable HMAC key used by Broadway Direct (mapped to TC_HISTORY_*). Telecharge
records use a separate provider namespace and account/drawing identifiers.
An existing reservation, even if unconfirmed, prevents another attempt.
Before enabling live processing, manually reconcile past attempts and
verify that each entrant is eligible and that the provider allows automation.
Do not retry unconfirmed attempts or clear reservations merely to retry.

The current provider login-frame timeout is reported distinctly. Missing
frames, unconfirmed authentication, ambiguous drawings or uncertain results
require manual review; no authentication bypass is attempted. The login
and entry selectors must be verified through provider-authorized means.
No live-submission tests are included.
