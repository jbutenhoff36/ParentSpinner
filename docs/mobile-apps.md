# KidSpin on iPhone and Android

The `mobile/` folder holds the app shells (Capacitor 9). They open the live KidSpin
site, so every web deploy updates the apps too, and sign-in, live spins and the
earned list work exactly as on the web.

## Build on a computer

```
cd mobile
npm ci
KIDSPIN_URL=https://your-kidspin-address npx cap sync   # defaults to https://kidspin.onrender.com
npx cap open android    # Android Studio
npx cap open ios        # Xcode (Mac only)
```

Every pull request that touches `mobile/` builds both shells in GitHub Actions
(`.github/workflows/apps.yml`) and attaches an Android test APK.

## Before the first store upload

- **App ID** is `com.northernlogic.kidspin`, matching IceBuddy. It can't change after the first upload, so confirm the company name first (HardWater uses `com.northlandlogic`).
- **Icons and splash** are in place, made from `public/icon.svg`. To redo them after a logo change, replace `mobile/assets/icon-only.png` and `mobile/assets/logo.png` (1024px) and run `npx @capacitor/assets generate --ios --android --iconBackgroundColor "#0B0B12" --splashBackgroundColor "#0B0B12"` in `mobile/`.
- **Hosting must not sleep**: the apps show an offline page if the server is asleep, and app reviewers will reject an app that doesn't load. Move off Render's free plan first.
- **Sign-in in the apps**: Google blocks its sign-in inside apps, so the Android app opens "Continue with Google" in the phone's browser (Custom Tab). When Google is done, the browser hands a one-time code back to the app through `com.northernlogic.kidspin://auth`, and the app trades it, with a PKCE verifier only it holds, for a session (`/api/auth/google/app-exchange`). It uses the website's existing Google client, so nothing changes in Google Cloud. The iPhone app still offers username and password only, because Apple would also require Sign in with Apple next to Google.
- **Apple guideline 4.2 (minimum functionality)**: Apple can reject apps that are only a website in a frame. Native push notifications and the app's own offline page help; describe the family features in the review notes and give the reviewer a demo parent account with a child set up.
- **Delete account** must be reachable inside the app (Apple 5.1.1(v), Google Play).
- **Children**: list the app for parents (Lifestyle or Productivity), not in Apple's Kids category or Google's "Designed for Families", unless you're ready for those programs' rules. Kids still use it, so answer the Play "target audience" form honestly, keep ads and analytics out of the child screens, and have the privacy policy reviewed for COPPA.
- **Privacy labels / Data safety**: account details (username, optional email and name), family content you enter (children's names, chores, rewards), and push tokens. No tracking, no data sold.
