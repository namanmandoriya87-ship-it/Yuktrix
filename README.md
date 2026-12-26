# YUKTRIX website

Five-page neumorphic site (Home, Websites, Automation, About, Contact) served by Flask.

## Run in VS Code

1. Open this folder in VS Code (File > Open Folder).
2. Open the terminal (Ctrl+`) and create a virtual environment:
   - Windows: `python -m venv .venv` then `.venv\Scripts\activate`
   - macOS/Linux: `python3 -m venv .venv` then `source .venv/bin/activate`
3. `pip install -r requirements.txt`
4. `python app.py`
5. Open http://127.0.0.1:5000

When VS Code asks, pick the `.venv` interpreter (Ctrl+Shift+P > "Python: Select Interpreter").

## Structure

- `app.py`: Flask app, `/` page, `/api/contact`, `/api/chat`, and `/api/faqs`
- `templates/index.html`: all five pages, FAQ section, and floating AI assistant widget
- `static/css/style.css`, `static/css/animations.css`: styles and motion
- `static/js/main.js`: page routing, theme toggle, demo switches, contact form, and AI assistant
- `data/enquiries.jsonl`: saved enquiries with auto-tags and source (`form` or `assistant`)

## AI FAQ & enquiry assistant

The assistant works out of the box with no API key using the built-in FAQ knowledge base and enquiry intent detection, and can submit enquiries directly to `/api/contact`.
To enable live AI replies, set either `GEMINI_API_KEY` (optional `GEMINI_MODEL`) or `OPENAI_API_KEY` (optional `OPENAI_BASE_URL`, `OPENAI_MODEL`) as environment variables — see `.env.example`.

## Email notifications (Gmail)

`app.py` automatically loads `.env` and is pre-configured to send every contact form and AI-assistant enquiry to `hello.yuktrix@gmail.com` via `smtp.gmail.com:587` (`Reply-To` is set to the visitor's email).

1. Enable **2-Step Verification** on the `hello.yuktrix@gmail.com` Google account.
2. Create a 16-character **App Password** under **Google Account → Security → App passwords**.
3. Paste it into `.env` as `SMTP_PASSWORD=xxxxxxxxxxxxxxxx` and restart `py app.py`.

Until `SMTP_PASSWORD` is set, enquiries are still safely saved to `data/enquiries.jsonl` and a warning is logged in the terminal.

## Before launch

Replace the sample email on the Contact page, review the About page wording, and run behind a production server (for example `gunicorn app:app`).
