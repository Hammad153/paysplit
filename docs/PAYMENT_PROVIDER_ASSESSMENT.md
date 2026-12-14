# Payment Provider Assessment (Paystack vs HePaid)

Researched 2026-12-14. Paystack docs return 403 to direct fetch for paystack.com/docs; the docs-v2.paystack.com mirror and search snippets were used. No credentials used.

## 1. Paystack test-mode dedicated virtual accounts (DVA)

- Creation works in test mode with a test secret key by setting `preferred_bank` to `test-bank` (https://docs-v2.paystack.com/docs/payments/dedicated-virtual-accounts/). Live providers are Wema and Titan-Paystack.
- The live feature is limited to registered Nigerian businesses that have completed go-live. This restricts production use, not test use (same page).
- `POST /dedicated_account/assign` is asynchronous. It returns "Assign dedicated account in progress" and the result arrives by webhook (same page). The `assign` flow in test mode is not explicitly documented. Unconfirmed: whether it accepts `test-bank`. Check by running it.
- Simulating a pay-in: the docs say test transfers to these accounts are sent through the Paystack demo bank app (same page). A search snippet of older docs mentions a demo bank flow (https://paystack.com/docs/payments/test-payments/). Pay-ins are manual in that app. No documented API "simulate" endpoint exists (none found).
- Webhooks: `charge.success` (sample has `channel: "dedicated_nuban"`), `dedicatedaccount.assign.success`, `dedicatedaccount.assign.failed`. Whether the demo bank triggers `charge.success` in test mode is not stated. Unconfirmed until tried.

## 2. Paystack test-mode transfers

Source: https://docs-v2.paystack.com/docs/transfers/single-transfers/

- Supported. "Test transfers always return success, because there is no processing involved." The sample response has `domain: "test"`.
- OTP: it can be disabled in Dashboard Preferences by unchecking "Confirm transfers before sending". The page does not say how OTP/finalize behaves in test mode. Unconfirmed.
- Webhooks `transfer.success`, `transfer.failed`, `transfer.reversed` are documented. Whether test transfers emit them is not stated. Unconfirmed.
- Test balance: not covered on that page. Unconfirmed.

Implication: transfers are the safest part of the demo. They always succeed in test mode, but the real failure and reversal paths need simulated or injected webhooks (signed with the test key) to exercise.

## 3. HePaid (https://hepaid-docs.tobee.dev/llms-full.txt)

About 112k characters. The last 12k were read and held only webhook samples.

- Virtual accounts: `POST /v1/virtual-accounts`, `GET /v1/virtual-accounts`, `GET /v1/virtual-accounts/{reference}`, `POST .../{reference}/deallocate`, `GET .../{reference}/transactions`, `PUT .../{reference}/identity`. The Nigerian gateway needs a BVN or NIN in `identity` (otherwise `identity_required`). The provider is Monnify, and direct-split organizations get `virtual_accounts_not_available_for_split`.
- Pay-in simulation: no HePaid-specific simulate endpoint. The only documented route is Monnify's Bank Simulator (https://websim.sdk.monnify.com/?#/bankingapp), used by paying the Wema number (bank code 035). The docs state it for wallets and `wallet.credited`. Their statement that "Test payments run on the gateways' sandboxes" implies it also applies to virtual accounts, which then fire `virtual_account.credited`. That is an inference.
- Transfers: `POST /v1/transfers`, `POST /v1/transfers/batches`, `GET /v1/transfers`, `GET /v1/balances`, `GET /v1/banks/resolve`. Name enquiry is required first, because a "mismatched name fails at the bank". Test-mode transfer behaviour and test balance funding are not described. Unconfirmed.
- Webhooks: `virtual_account.credited`, `transfer.succeeded`, `transfer.failed`, `transfer.reversed`, `transfer_batch.completed`, `ping`.
- Signature: header `HePaid-Signature: t=<unix>,v1=<hex>`, HMAC-SHA256 over `{t}.{raw body}` with the `whsec_` secret. Also `HePaid-Event-Id` and `HePaid-Event-Type`. Up to 8 retries.
- Idempotency: `Idempotency-Key` header is mandatory on every write (`400 idempotency_key_required` if missing). Replays return `Idempotent-Replayed: true`, reuse with a different body returns 422, and 5xx releases the key.
- Test base URL `https://hepaid-be-dev-14573850302.europe-west1.run.app/v1`. Keys use the `hp_test_` prefix. Production and staging are not deployed, so the host looks like a dev deployment.

## 4. Recommendation

Stay on Paystack. No confirmed limitation forces a switch.

- DVA creation in test mode (`test-bank`), the assign webhooks, `charge.success` with `dedicated_nuban`, and always-successful test transfers are all documented.
- Two unconfirmed points need one live check in the Paystack test dashboard: (a) that the demo bank pay-in fires `charge.success` to the webhook URL, and (b) that test transfers emit `transfer.*` webhooks without OTP. If (a) fails, the fallback is a signed replay of a `charge.success` payload using the test secret. That is a weaker "genuine" demo, so disclose it.
- HePaid is not a clearly better sandbox. Pay-in simulation depends on an external Monnify simulator, test-mode transfers are undocumented, a BVN or NIN is required, and the host is a dev deployment. Switching would be justified only if the Paystack demo bank path is confirmed not to deliver webhooks.
