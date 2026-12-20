# LizAI: QR-Based School Attendance

A web app that replaces paper registers. Teachers run attendance sessions, and students check in by scanning a QR code that refreshes every 15 seconds.

**Live:** https://lizai.com

## What it does
A teacher starts a session from a passcode-protected organiser dashboard. Students scan the QR code shown on screen to check in, then check in again later in the session to be marked fully present. When the session ends, the teacher downloads an Excel attendance report.

## Features
- One-time student registration with name and student number
- QR code that refreshes every 15 seconds, so a screenshot can't be shared with absent classmates
- Two-step check-in and check-out, so students are only marked fully present if they attend both
- Teacher dashboard to start and end sessions
- Excel report with an attendance percentage per student, colour-coded by level
- Teacher login with Supabase Auth
- Admin approval for new teacher accounts, using an email with Approve and Reject buttons

## Tech Stack
- Vite and TypeScript
- Tailwind CSS
- Supabase (database and authentication)
- Vercel (hosting, with automatic deploys from `main`)

## Running locally
1. Clone the repository and run `npm install`
2. Create a `.env.local` file with your Supabase URL and key (see the variable names used in the code)
3. Run `npm run dev` and open the local URL

## Author
Built by popodev24
