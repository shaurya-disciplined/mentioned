# Mentioned

Just mention it. A voice-first health companion for people in India. It remembers body and mind, and helps you prepare for a doctor or therapy visit. English and Hinglish.

The screens in this version are placeholders. The app starts with no environment file.

## npm

```bash
npm ci
npm run check
npm start
```

`npm start` serves the built app at http://127.0.0.1:3000.

`npm run dev` serves the web app on the same port for interface work. The production server, including `/api/health` and the security headers, is `npm start`.

`npm run check` typechecks, lints, runs unit tests, builds, and checks the built app for banned browser speech calls.

## Docker

```bash
docker compose up --build
```

No environment file is required. The app listens on port 3000. Empty variables are treated as unset.
