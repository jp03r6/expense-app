# Sign in

A person with an account types an email and password on the sign-in page and lands in the app. A wrong password gets a plain message. The sign-in survives a reload. There is no sign-up screen: accounts are created in the Firebase console, so the seeded test user stands in.

## Sub-features

- `signin-reject` a wrong password is refused with "Wrong email or password."
- `signin-ok` the right password opens the app.
- `signin-who` Settings names the signed-in account.
- `signin-persist` a reload keeps the person signed in.

## How to get to it (user POV)

- Open the site. When signed out, the sign-in page (`#accountSignedOut`) is the first screen, on desktop and phone.
- Sign out lives in Settings, under the account panel (`#btnSignOut`).

## Driving it with drive.mjs

Preconditions:

- Launch and doctor passed. The test user exists.
- Command: `node scripts/drive.mjs sign-in`.

- **Open.** `page.goto(BASE + '/?emulator')`. `#accountSignedOut` is visible.
- **Wrong password.** Fill `#accountEmail` and `#accountPassword` (`wrong-password-1`), click `#btnSignIn`. `#accountMessage` ends as `Wrong email or password.` (it first says `Signing in…`).
- **Right password.** Fill the password, click `#btnSignIn`. `#accountSignedOut` becomes hidden. `localStorage.expensesnap_account_uid` is set.
- **Who am I.** Click the visible `[data-tab=tab-settings]`. The account area contains `verify@example.test`.
- **Second view.** POST `/identitytoolkit.googleapis.com/v1/projects/demo-expensesnap/accounts:query` on `:9099` with `Authorization: Bearer owner`. The uid from localStorage is in the list with the right email.
- **Persist.** `page.reload()`, wait 2.5 s. `#accountSignedOut` is still not visible.

## Gotchas

- The wrong-password attempt logs a 400 console error from the emulator. The script allows exactly that and nothing else on this feature.
- The emulator has no rate limiting and no password policy. Live does (8+ characters, `auth/too-many-requests`). Neither is proven here.
- Without `?emulator` the page would use the live Firebase project. Never remove it from the URL.
- Sign-out, password reset (`#btnResetPassword`) and the move-local-data button (`#btnMoveLocal`) are not driven.
