# Fashion Bay CRM
Native Expo app for Android and iPhone. Public download, existing staff accounts only. Requires internet. No self registration. Sessions stay in memory. Inbox shows 250 conversations, up to 1000 scheduling events and 80 messages and notes per detail list. Pull to refresh. Notes are internal. Outbound messaging remains in the web CRM.

Run npm install, npx expo install --fix, npm test and npx expo start in mobile. For signed builds link the approved Expo organization with eas init, verify the identifiers against the store records and run eas build --platform all --profile production. Never upload a debug-signed artifact to a store.

## Proposed listing
Fashion Bay CRM
Manage customer enquiries and follow-ups with your Fashion Bay team.

For authorized Fashion Bay staff. Sign in with your existing work account to browse recent conversations, find your assigned customers, check upcoming follow-ups and record product, stock and payment notes. Call a customer through your phone dialer. Internet required.

## Release checks
Test sign-in, sign-out, offline errors, access isolation, viewer restrictions, keyboard, calling and scheduling on both platforms. Verify production access is restricted to invited staff. Supply a dedicated reviewer account with synthetic data. Confirm privacy and support URLs, disclosures, rating, screenshots, signing ownership and public distribution in each console before review.
