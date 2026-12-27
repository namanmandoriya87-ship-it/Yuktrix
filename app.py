"""YUKTRIX website: serves the five-page site, contact enquiries, and AI FAQ/enquiry assistant."""
import json
import os
import re
import smtplib
import urllib.error
import urllib.request
from datetime import datetime, timezone
from email.message import EmailMessage
from pathlib import Path

from flask import Flask, jsonify, render_template, request

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = Path("/tmp/yuktrix-data") if os.environ.get("VERCEL") else BASE_DIR / "data"
DATA_FILE = DATA_DIR / "enquiries.jsonl"
try:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
except OSError:
    pass


def load_dotenv_file(path: Path) -> None:
    """Load simple KEY=VALUE pairs from a local .env file without extra packages."""
    if not path.is_file():
        return
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ('"', "'"):
            value = value[1:-1]
        if key and value:
            os.environ[key] = value


load_dotenv_file(BASE_DIR / ".env")

DEFAULT_NOTIFY_EMAIL = "hello.yuktrix@gmail.com"
DEFAULT_SMTP_HOST = "smtp.gmail.com"

app = Flask(
    __name__,
    template_folder=str(BASE_DIR / "templates"),
    static_folder=str(BASE_DIR / "static"),
)
app.config["MAX_CONTENT_LENGTH"] = 32 * 1024  # reject oversized requests

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
TOKEN_RE = re.compile(r"[a-z0-9]+")
SERVICES = {"Website", "Automation system", "Website and automation"}
ALLOWED_SOURCES = {"form", "assistant"}

STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "but", "by", "can", "do",
    "does", "for", "from", "get", "have", "i", "if", "in", "is", "it",
    "me", "my", "of", "on", "or", "our", "please", "so", "tell", "that",
    "the", "this", "to", "us", "want", "we", "with", "would", "you", "your",
}

FAQ_KB = [
    {
        "id": "services",
        "question": "What services do you offer?",
        "answer": (
            "YUKTRIX offers two core services: Website design and development "
            "(fast, responsive, easy-to-edit company websites) and Automation systems "
            "(connecting forms, inboxes, spreadsheets, payments, and messaging tools "
            "so routine work runs on its own). You can start with either one or plan both together."
        ),
        "keywords": ["service", "services", "offer", "build", "provide", "what do you do", "help"],
        "service": "",
    },
    {
        "id": "websites",
        "question": "What is included in a website project?",
        "answer": (
            "Every website is responsive (mobile-first), quick to load, structured for search engines, "
            "built to convert with clear calls to action and direct contact forms, and secured with HTTPS, "
            "backups, and post-launch fixes. Typical pages include Home, About, Services, Portfolio, "
            "Pricing, Blog, and Contact."
        ),
        "keywords": [
            "website", "websites", "site", "web", "page", "pages", "design", "development",
            "responsive", "mobile", "seo", "search", "fast", "load", "https", "secure", "portfolio",
        ],
        "service": "Website",
    },
    {
        "id": "automation",
        "question": "How does automation work?",
        "answer": (
            "We connect the tools you already use so repetitive steps happen automatically, with a person "
            "stepping in only where judgement matters. Common workflows include lead capture to CRM/sheet "
            "with instant replies and team alerts, invoice tracking with polite overdue reminders, and "
            "scheduled reports delivered without spreadsheet chasing."
        ),
        "keywords": [
            "automation", "automate", "automated", "workflow", "workflows", "system", "systems",
            "crm", "sheet", "spreadsheet", "invoice", "invoices", "reminder", "reminders",
            "report", "reports", "lead", "leads", "connect", "integration", "manual",
        ],
        "service": "Automation system",
    },
    {
        "id": "process",
        "question": "How does a project run?",
        "answer": (
            "Every website or automation follows four steps: 1) Listen — we learn how your business "
            "works today and what should change. 2) Plan — you get a short written plan covering scope, "
            "pages or workflows, and timing. 3) Build — we build in stages and share working results "
            "early. 4) Launch and support — we go live, test everything, and stay available afterwards."
        ),
        "keywords": [
            "process", "step", "steps", "run", "work", "how long", "timeline", "time",
            "duration", "stage", "stages", "plan", "listen", "launch", "deliver", "delivery",
        ],
        "service": "",
    },
    {
        "id": "pricing",
        "question": "How much does a website or automation cost?",
        "answer": (
            "Our launch-friendly packages start at ₹2,999 for Workflow Automation, "
            "₹3,999 for a Starter Website (up to 3 pages), and ₹6,999 for the Complete Growth System "
            "(multi-page custom website + automated lead logging, instant replies, team alerts, and 30 days of support). "
            "Share a few lines about your project below and we will reply within two working days."
        ),
        "keywords": [
            "price", "pricing", "cost", "costs", "charge", "charges", "budget", "quote",
            "estimate", "rate", "rates", "fee", "fees", "how much", "expensive", "afford",
        ],
        "service": "",
        "suggest_enquiry": True,
    },
    {
        "id": "editing",
        "question": "Can we edit the website ourselves after launch?",
        "answer": (
            "Yes. Our websites are built to be edited by you, not only by us. You can update text and "
            "images yourself, and we include a short walkthrough so your team feels comfortable making changes. "
            "All work is clean and documented so you or another developer can extend it later."
        ),
        "keywords": [
            "edit", "update", "change", "content", "cms", "maintain", "own", "ownership",
            "handover", "walkthrough", "documented", "documentation", "source", "code",
        ],
        "service": "Website",
    },
    {
        "id": "support",
        "question": "Do you provide support after launch?",
        "answer": (
            "Yes. We stay available after launch for HTTPS, backups, fixes, workflow monitoring, "
            "and adjustments so both your website and automations keep running smoothly."
        ),
        "keywords": [
            "support", "after", "maintenance", "backup", "backups", "monitor", "monitoring",
            "fix", "fixes", "bug", "bugs", "issue", "help", "healthy",
        ],
        "service": "",
    },
    {
        "id": "about",
        "question": "What does YUKTRIX mean and who are you?",
        "answer": (
            "YUKTRIX is a small, practical team helping growing businesses get great websites and "
            "time-saving automations. The name comes from 'Yukti' — a Sanskrit and Hindi word for a "
            "clever method or smart solution. We work with plain language, simple-first design, and "
            "clean builds meant to last."
        ),
        "keywords": [
            "yuktrix", "yukti", "about", "team", "name", "meaning", "sanskrit", "hindi",
            "who", "company", "mindset", "values", "jargon",
        ],
        "service": "",
    },
    {
        "id": "contact",
        "question": "How can I contact YUKTRIX or start a project?",
        "answer": (
            "You can send an enquiry right here using the quick form, email hello.yuktrix@gmail.com, "
            "or message us on WhatsApp at +91 88398 45530. We reply within two working days with "
            "questions or a suggested next step."
        ),
        "keywords": [
            "contact", "email", "mail", "whatsapp", "phone", "number", "reach",
            "talk", "speak", "call", "reply", "respond", "start", "hire", "book",
            "enquiry", "inquiry", "project", "get in touch",
        ],
        "service": "",
        "suggest_enquiry": True,
    },
]

ENQUIRY_PHRASES = (
    "start a project", "need a website", "need an automation", "want a website",
    "want an automation", "get a quote", "request a quote", "build me", "build a",
    "hire you", "work with you", "book a call", "schedule a call", "contact you",
    "send an enquiry", "send enquiry", "send inquiry", "submit enquiry", "i need",
    "we need", "looking for", "interested in",
)

SYSTEM_PROMPT = """You are the helpful AI assistant for YUKTRIX, a small team that designs and builds company websites and automation systems.
Answer ONLY using the facts below. Do not invent prices, exact turnaround guarantees, office locations, or team names.
Keep answers concise (2 to 4 short sentences), friendly, and in plain language with no jargon.
If the user asks for a quote, custom project, or wants to get in touch, briefly answer and invite them to fill in the quick enquiry form.

Facts about YUKTRIX:
- Name meaning: "Yukti" is a Sanskrit and Hindi word for a clever method or smart solution.
- Values: Plain language, simple first, built to last (clean, documented work).
- Services:
  1. Website design and development: responsive (mobile-first), quick to load, SEO-friendly structure, editable by the client with a walkthrough, clear CTAs and contact forms, HTTPS/backups/post-launch fixes. Typical pages: Home, About, Services, Portfolio, Pricing, Blog, Contact.
  2. Automation systems: connects existing tools (forms, inbox, spreadsheets, payments, messaging) for workflows like lead capture -> CRM/sheet -> instant reply -> team alert; invoice due-date tracking & polite reminders; scheduled reports. Documented in plain language with monitoring and fixes after launch.
- Project process: 4 steps — Listen, Plan (short written plan with scope, pages/workflows, timing), Build (in stages with early working results), Launch and support.
- Launch timelines: Starter websites typically launch in 5–7 days; complete website + automation systems take 7–12 days depending on complexity.
- Existing websites: Yes, we can connect current forms, WhatsApp, or spreadsheets to automated workflows without rebuilding the design.
- Technical skill: No coding knowledge needed — everything runs automatically with a walkthrough and plain-language documentation.
- Monthly charges: No hidden fees from us; transparent one-time build fee using free or low-cost tiers (Google Sheets, Gmail, WhatsApp, etc.) wherever possible.
- Integrations: WhatsApp, Gmail, Google Sheets, Google Calendar, Razorpay, and custom Python APIs.
- Starting prices: Starter Website from ₹3,999 (up to 3 pages, mobile-first, fast load, basic SEO, WhatsApp & enquiry form, walkthrough); Workflow Automation from ₹2,999 (automate existing forms, spreadsheets, payment/appointment reminders, or daily reports with plain-language docs); Complete Growth System (Most Popular) from ₹6,999 (multi-page custom website + automated lead-to-Google Sheets logging, instant email/WhatsApp auto-replies, team alerts, and 30 days of support).
- Contact: Enquiry form on the website or inside this chat, email hello.yuktrix@gmail.com, WhatsApp +91 88398 45530.
- Reply time: Within two working days.
"""


def _tokens(text: str) -> set[str]:
    return {t for t in TOKEN_RE.findall(text.lower()) if t not in STOPWORDS and len(t) > 1}


def detect_service(text: str) -> str:
    low = text.lower()
    wants_web = any(w in low for w in ("website", "web site", "site", "web page", "landing page", "portfolio", "blog"))
    wants_auto = any(w in low for w in ("automation", "automate", "workflow", "crm", "invoice", "reminder", "report", "bot", "zapier", "sheet"))
    if wants_web and wants_auto:
        return "Website and automation"
    if wants_auto:
        return "Automation system"
    if wants_web:
        return "Website"
    return ""


def detect_enquiry_intent(text: str) -> bool:
    low = text.lower()
    if any(phrase in low for phrase in ENQUIRY_PHRASES):
        return True
    return any(w in _tokens(low) for w in {"quote", "pricing", "price", "cost", "hire", "book", "enquiry", "inquiry", "project", "budget"})


def infer_tags(service: str, message: str) -> list[str]:
    low = message.lower()
    tags = []
    if service:
        tags.append(service.lower().replace(" ", "-"))
    if any(w in low for w in ("urgent", "asap", "immediately", "soon", "deadline")):
        tags.append("urgent")
    if any(w in low for w in ("price", "pricing", "cost", "budget", "quote")):
        tags.append("quote-request")
    if any(w in low for w in ("invoice", "payment", "reminder")):
        tags.append("invoicing")
    if any(w in low for w in ("lead", "crm", "enquiry", "inquiry", "form", "whatsapp")):
        tags.append("lead-automation")
    if any(w in low for w in ("report", "dashboard", "spreadsheet", "sheet")):
        tags.append("reporting")
    return tags


def match_faq_answer(question: str) -> dict:
    low = question.lower().strip()
    q_tokens = _tokens(low)
    suggested_service = detect_service(low)
    enquiry_intent = detect_enquiry_intent(low)

    if any(low == g or low.startswith(g + " ") or low.startswith(g + "!") for g in ("hi", "hello", "hey", "namaste", "good morning", "good afternoon", "good evening")):
        if len(low.split()) <= 4:
            return {
                "reply": (
                    "Hi! I am the YUKTRIX assistant. Ask me anything about our websites, "
                    "automation systems, project process, or pricing — or share what you need "
                    "and I can help you submit an enquiry right here."
                ),
                "mode": "faq",
                "suggest_enquiry": False,
                "suggested_service": "",
                "suggestions": [
                    "What services do you offer?",
                    "How does automation work?",
                    "How much does it cost?",
                    "Start a project",
                ],
            }

    best = None
    best_score = 0
    for item in FAQ_KB:
        score = 0
        for kw in item["keywords"]:
            if " " in kw:
                if kw in low:
                    score += 4
            elif kw in q_tokens:
                score += 2
        q_item_tokens = _tokens(item["question"])
        score += len(q_tokens & q_item_tokens)
        if score > best_score:
            best_score = score
            best = item

    if best and best_score >= 2:
        suggestions = [
            item["question"]
            for item in FAQ_KB
            if item["id"] != best["id"] and item["id"] in {"services", "websites", "automation", "process", "pricing"}
        ][:3]
        if not (enquiry_intent or best.get("suggest_enquiry")):
            suggestions.append("Start a project")
        return {
            "reply": best["answer"],
            "mode": "faq",
            "suggest_enquiry": bool(enquiry_intent or best.get("suggest_enquiry")),
            "suggested_service": suggested_service or best.get("service", ""),
            "suggestions": suggestions,
        }

    if enquiry_intent or suggested_service:
        label = f" for a {suggested_service.lower()}" if suggested_service else ""
        return {
            "reply": (
                f"We would be happy to help{label}! Fill in the quick enquiry form below with "
                "your name, email, and a short note — our team will reply within two working days."
            ),
            "mode": "faq",
            "suggest_enquiry": True,
            "suggested_service": suggested_service,
            "suggestions": [
                "How does a project run?",
                "What is included in a website project?",
                "How does automation work?",
            ],
        }

    return {
        "reply": (
            "I can answer questions about YUKTRIX websites, automation systems, our 4-step process, "
            "editing/support, pricing, or how to get in touch. If you have a specific project in mind, "
            "open the enquiry form below and our team will reply within two working days."
        ),
        "mode": "faq",
        "suggest_enquiry": True,
        "suggested_service": suggested_service,
        "suggestions": [
            "What services do you offer?",
            "How does automation work?",
            "How does a project run?",
        ],
    }


def _clean_history(raw_history) -> list[dict]:
    if not isinstance(raw_history, list):
        return []
    cleaned = []
    for turn in raw_history[-8:]:
        if not isinstance(turn, dict):
            continue
        role = turn.get("role")
        content = str(turn.get("content", "")).strip()[:800]
        if role in ("user", "assistant") and content:
            cleaned.append({"role": role, "content": content})
    return cleaned


def _call_gemini(message: str, history: list[dict]) -> str | None:
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None
    model = os.environ.get("GEMINI_MODEL", "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    contents = []
    for turn in history:
        contents.append({
            "role": "user" if turn["role"] == "user" else "model",
            "parts": [{"text": turn["content"]}],
        })
    contents.append({"role": "user", "parts": [{"text": message}]})
    payload = {
        "system_instruction": {"parts": [{"text": SYSTEM_PROMPT}]},
        "contents": contents,
        "generationConfig": {"temperature": 0.4, "maxOutputTokens": 260},
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    candidates = data.get("candidates") or []
    parts = ((candidates[0].get("content") or {}).get("parts") or []) if candidates else []
    text = "".join(str(p.get("text", "")) for p in parts).strip()
    return text or None


def _call_openai_compat(message: str, history: list[dict]) -> str | None:
    api_key = os.environ.get("OPENAI_API_KEY", "").strip()
    if not api_key:
        return None
    base_url = (os.environ.get("OPENAI_BASE_URL", "https://api.openai.com/v1").strip() or "https://api.openai.com/v1").rstrip("/")
    model = os.environ.get("OPENAI_MODEL", "gpt-4o-mini").strip() or "gpt-4o-mini"
    messages = [{"role": "system", "content": SYSTEM_PROMPT}]
    messages.extend(history)
    messages.append({"role": "user", "content": message})
    payload = {
        "model": model,
        "messages": messages,
        "temperature": 0.4,
        "max_tokens": 260,
    }
    req = urllib.request.Request(
        f"{base_url}/chat/completions",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    choices = data.get("choices") or []
    text = str(((choices[0].get("message") or {}).get("content") or "")).strip() if choices else ""
    return text or None


def call_ai_provider(message: str, history: list[dict]) -> str | None:
    """Calls Gemini or an OpenAI-compatible API if configured; returns None otherwise."""
    for name, fn in (("Gemini", _call_gemini), ("OpenAI-compatible", _call_openai_compat)):
        try:
            reply = fn(message, history)
            if reply:
                return reply
        except (urllib.error.URLError, TimeoutError, KeyError, IndexError, ValueError) as exc:
            app.logger.warning("%s AI request failed: %s", name, exc)
    return None


def notify_by_email(enquiry: dict) -> bool:
    """Email the enquiry to Gmail (or configured SMTP). Returns True when sent."""
    host = os.environ.get("SMTP_HOST", "").strip() or DEFAULT_SMTP_HOST
    port = int(os.environ.get("SMTP_PORT", "587").strip() or "587")
    to_addr = os.environ.get("NOTIFY_TO", "").strip() or DEFAULT_NOTIFY_EMAIL
    user = os.environ.get("SMTP_USER", "").strip() or to_addr
    password = os.environ.get("SMTP_PASSWORD", "").replace(" ", "").strip()
    from_addr = os.environ.get("SMTP_FROM", "").strip() or user

    if not host or not to_addr:
        return False
    if "gmail.com" in host.lower() and not password:
        app.logger.warning(
            "Gmail delivery skipped: set SMTP_PASSWORD (Gmail App Password) in .env to send enquiries to %s.",
            to_addr,
        )
        return False

    msg = EmailMessage()
    msg["Subject"] = f"New YUKTRIX enquiry from {enquiry['name']} ({enquiry['service']})"
    msg["From"] = from_addr
    msg["To"] = to_addr
    msg["Reply-To"] = enquiry["email"]
    tags_line = f"Tags: {', '.join(enquiry['tags'])}\n" if enquiry.get("tags") else ""
    msg.set_content(
        f"Name: {enquiry['name']}\n"
        f"Email: {enquiry['email']}\n"
        f"Service: {enquiry['service']}\n"
        f"Source: {enquiry.get('source', 'form')}\n"
        f"{tags_line}\n"
        f"{enquiry['message']}\n"
    )
    with smtplib.SMTP(host, port, timeout=15) as smtp:
        smtp.starttls()
        if user and password:
            smtp.login(user, password)
        smtp.send_message(msg)
    return True


def save_enquiry(name: str, email: str, service: str, message: str, source: str = "form") -> tuple[dict, bool]:
    clean_source = source if source in ALLOWED_SOURCES else "form"
    enquiry = {
        "received_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "name": name,
        "email": email,
        "service": service,
        "source": clean_source,
        "tags": infer_tags(service, message),
        "message": message,
    }
    try:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        with DATA_FILE.open("a", encoding="utf-8") as f:
            f.write(json.dumps(enquiry, ensure_ascii=False) + "\n")
    except OSError as exc:
        app.logger.warning("Local enquiry backup skipped: %s", exc)

    emailed = False
    try:
        emailed = notify_by_email(enquiry)
    except Exception as exc:  # the enquiry is already saved, so don't fail the visitor
        app.logger.warning("Email notification failed: %s", exc)
    return enquiry, emailed


@app.get("/")
def index():
    return render_template("index.html", faqs=FAQ_KB[:6])


@app.get("/api/faqs")
def list_faqs():
    faqs = [{"id": item["id"], "question": item["question"], "answer": item["answer"]} for item in FAQ_KB]
    ai_enabled = bool(os.environ.get("GEMINI_API_KEY", "").strip() or os.environ.get("OPENAI_API_KEY", "").strip())
    return jsonify(faqs=faqs, ai_enabled=ai_enabled)


@app.post("/api/chat")
def chat():
    data = request.get_json(silent=True) or {}
    message = str(data.get("message", "")).strip()
    if not message:
        return jsonify(error="Please type a question or message."), 400
    if len(message) > 1000:
        return jsonify(error="Please keep your message under 1,000 characters."), 400

    history = _clean_history(data.get("history"))
    fallback = match_faq_answer(message)
    ai_reply = call_ai_provider(message, history)
    if ai_reply:
        return jsonify(
            reply=ai_reply,
            mode="ai",
            suggest_enquiry=fallback["suggest_enquiry"],
            suggested_service=fallback["suggested_service"],
            suggestions=fallback["suggestions"],
        )
    return jsonify(fallback)


@app.post("/api/contact")
def contact():
    data = request.get_json(silent=True) or {}
    name = str(data.get("name", "")).strip()
    email = str(data.get("email", "")).strip()
    service = str(data.get("service", "")).strip()
    message = str(data.get("message", "")).strip()
    source = str(data.get("source", "form")).strip()

    if not name or len(name) > 100:
        return jsonify(error="Please enter your name."), 400
    if not EMAIL_RE.match(email) or len(email) > 200:
        return jsonify(error="Please enter a valid email address."), 400
    if service not in SERVICES:
        return jsonify(error="Please choose a service."), 400
    if len(message) < 10 or len(message) > 3000:
        return jsonify(error="Please describe what you need in at least 10 characters."), 400

    enquiry, emailed = save_enquiry(name, email, service, message, source=source)
    reply = (
        f"Thank you, {name}. Your {service.lower()} enquiry has been saved "
        "and we will reply within two working days."
    )
    return jsonify(ok=True, emailed=emailed, reply=reply, tags=enquiry["tags"]), 201


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    debug = os.environ.get("FLASK_DEBUG", "false").lower() in ("1", "true", "yes")
    app.run(host="0.0.0.0", port=port, debug=debug)
