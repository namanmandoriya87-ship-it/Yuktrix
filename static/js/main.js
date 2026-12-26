(function () {
  "use strict";

  /* ---------- Page routing (#home, #simulator, #pricing, #faq, #websites, #automation, #about, #contact) ---------- */
  var pages = ["home", "websites", "automation", "about", "contact"];
  function show() {
    var raw = (location.hash || "#home").slice(1);
    var scrollTargetId = raw === "simulator" || raw === "pricing" || raw === "faq" ? raw : "";
    var h = scrollTargetId ? "home" : raw;
    if (pages.indexOf(h) < 0) h = "home";
    pages.forEach(function (p) {
      document.getElementById("p-" + p).classList.toggle("active", p === h);
    });
    var navTarget = scrollTargetId === "simulator" || scrollTargetId === "faq" ? "#" + scrollTargetId : "#" + h;
    document.querySelectorAll("header nav a").forEach(function (a) {
      if (a.getAttribute("href") === navTarget) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    if (scrollTargetId) {
      var targetEl = document.getElementById(scrollTargetId);
      if (targetEl) {
        setTimeout(function () {
          targetEl.scrollIntoView({ behavior: "smooth", block: "start" });
        }, 40);
      }
    } else {
      window.scrollTo(0, 0);
    }
  }
  window.addEventListener("hashchange", show);
  show();

  /* ---------- Light / dark theme ---------- */
  var root = document.documentElement;
  var themeToggle = document.getElementById("theme");
  var darkQuery = matchMedia("(prefers-color-scheme:dark)");
  var savedTheme = null;
  try {
    savedTheme = localStorage.getItem("yuktrix-theme");
    if (savedTheme) root.setAttribute("data-theme", savedTheme);
  } catch (e) {}
  function syncThemeToggle() {
    var active = root.getAttribute("data-theme");
    themeToggle.checked = active === "dark" || (!active && darkQuery.matches);
  }
  syncThemeToggle();
  if (darkQuery.addEventListener) {
    darkQuery.addEventListener("change", syncThemeToggle);
  }
  themeToggle.addEventListener("change", function () {
    var next = themeToggle.checked ? "dark" : "light";
    root.setAttribute("data-theme", next);
    try { localStorage.setItem("yuktrix-theme", next); } catch (e) {}
  });

  /* ---------- Manual vs automated demo ---------- */
  var after = { t1: "Saved and answered instantly", t2: "Reminder sent on its own", t3: "Delivered every Monday" };
  var before = { t1: "Someone copies it into a sheet", t2: "Someone remembers to follow up", t3: "Someone builds it by hand" };
  document.querySelectorAll(".task").forEach(function (t) {
    var b = t.querySelector(".sw"), s = t.querySelector("small");
    b.addEventListener("click", function () {
      var on = b.getAttribute("aria-checked") !== "true";
      b.setAttribute("aria-checked", on);
      t.classList.toggle("on", on);
      s.textContent = on ? after[t.id] : before[t.id];
    });
  });

  /* ---------- Contact form -> Flask /api/contact ---------- */
  var form = document.getElementById("enq");
  var out = document.getElementById("out");
  var msgEl = document.getElementById("outtxt");
  var btn = form.querySelector("button[type=submit]");

  function say(text, ok) {
    msgEl.textContent = text;
    msgEl.style.color = ok ? "var(--acc)" : "var(--ink)";
    out.classList.add("show");
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var payload = {
      name: form.name.value.trim(),
      email: form.email.value.trim(),
      service: form.querySelector("input[name=svc]:checked").value,
      message: form.msg.value.trim()
    };
    btn.disabled = true;
    btn.textContent = "Sending...";
    fetch("/api/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (res.ok) {
          say("Thank you. We have your enquiry and will reply within two working days.", true);
          form.reset();
        } else {
          say(res.body.error || "Something went wrong. Please check the form and try again.", false);
        }
      })
      .catch(function () {
        say("We could not reach the server. Please try again in a moment.", false);
      })
      .finally(function () {
        btn.disabled = false;
        btn.textContent = "Send enquiry";
      });
  });

  /* ---------- AI FAQ & Enquiry Assistant ---------- */
  var fab = document.getElementById("yk-ai-fab");
  var panel = document.getElementById("yk-ai-panel");
  var closeBtn = document.getElementById("yk-ai-close");
  var resetBtn = document.getElementById("yk-ai-reset");
  var messagesEl = document.getElementById("yk-ai-messages");
  var chipsEl = document.getElementById("yk-ai-chips");
  var statusEl = document.getElementById("yk-ai-status");
  var chatForm = document.getElementById("yk-ai-form");
  var chatInput = document.getElementById("yk-ai-input");
  var sendBtn = document.getElementById("yk-ai-send");
  var enqForm = document.getElementById("yk-ai-enquiry");
  var enqOpenBtn = document.getElementById("yk-ai-enq-open");
  var enqCancelBtn = document.getElementById("yk-ai-enq-cancel");
  var enqName = document.getElementById("yk-ai-name");
  var enqEmail = document.getElementById("yk-ai-email");
  var enqService = document.getElementById("yk-ai-service");
  var enqMsg = document.getElementById("yk-ai-enq-msg");
  var enqErr = document.getElementById("yk-ai-enq-err");
  var enqSubmit = document.getElementById("yk-ai-enq-submit");
  var faqOpenBtn = document.getElementById("yk-faq-open-ai");

  if (!fab || !panel) return;

  var DEFAULT_CHIPS = [
    "What services do you offer?",
    "How does automation work?",
    "How does a project run?",
    "How much does it cost?",
    "Start a project"
  ];
  var history = [];
  var lastUserText = "";

  function scrollChat() {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function addMessage(role, text, extraClass) {
    var div = document.createElement("div");
    div.className = "yk-ai-msg " + role + (extraClass ? " " + extraClass : "");
    div.textContent = text;
    messagesEl.appendChild(div);
    scrollChat();
    return div;
  }

  function setStatus(isAi) {
    statusEl.textContent = "";
    var dot = document.createElement("span");
    dot.className = "yk-ai-dot";
    dot.setAttribute("aria-hidden", "true");
    statusEl.appendChild(dot);
    statusEl.appendChild(document.createTextNode(isAi ? "AI Assistant Online" : "Instant FAQ & Enquiry"));
  }

  function renderChips(items) {
    chipsEl.textContent = "";
    (items || []).forEach(function (label) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "yk-ai-chip";
      b.textContent = label;
      b.addEventListener("click", function () {
        if (label === "Start a project") {
          openEnquiry("", lastUserText);
          return;
        }
        sendQuestion(label);
      });
      chipsEl.appendChild(b);
    });
  }

  function resetChat() {
    history = [];
    lastUserText = "";
    messagesEl.textContent = "";
    enqForm.hidden = true;
    enqErr.hidden = true;
    addMessage(
      "bot",
      "Hi! I am the YUKTRIX assistant. Ask me about our websites, automation systems, process, or pricing — or click 'Send enquiry' below to reach our team."
    );
    renderChips(DEFAULT_CHIPS);
  }

  function openEnquiry(service, prefill) {
    if (service) enqService.value = service;
    if (prefill && !enqMsg.value.trim()) enqMsg.value = prefill;
    enqErr.hidden = true;
    enqForm.hidden = false;
    enqName.focus();
  }

  function openPanel() {
    panel.hidden = false;
    fab.setAttribute("aria-expanded", "true");
    fab.setAttribute("aria-label", "Close YUKTRIX AI assistant");
    chatInput.focus();
  }

  function closePanel() {
    panel.hidden = true;
    fab.setAttribute("aria-expanded", "false");
    fab.setAttribute("aria-label", "Open YUKTRIX AI assistant");
    fab.focus();
  }

  function showTyping() {
    var div = document.createElement("div");
    div.className = "yk-ai-msg bot yk-ai-typing";
    div.setAttribute("aria-label", "Assistant is typing");
    for (var i = 0; i < 3; i++) {
      div.appendChild(document.createElement("span"));
    }
    messagesEl.appendChild(div);
    scrollChat();
    return div;
  }

  function sendQuestion(text) {
    var q = (text || "").trim();
    if (!q || sendBtn.disabled) return;
    lastUserText = q;
    addMessage("user", q);
    history.push({ role: "user", content: q });
    chatInput.value = "";
    chipsEl.textContent = "";
    sendBtn.disabled = true;
    var typing = showTyping();

    fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: q, history: history.slice(-8) })
    })
      .then(function (r) {
        return r.json().then(function (j) { return { ok: r.ok, body: j }; });
      })
      .then(function (res) {
        typing.remove();
        if (!res.ok) {
          addMessage("bot", res.body.error || "Sorry, something went wrong. Please try again.");
          renderChips(DEFAULT_CHIPS);
          return;
        }
        var reply = res.body.reply || "How can I help you today?";
        addMessage("bot", reply);
        history.push({ role: "assistant", content: reply });
        setStatus(res.body.mode === "ai");
        renderChips(res.body.suggestions || DEFAULT_CHIPS);
        if (res.body.suggest_enquiry) {
          openEnquiry(res.body.suggested_service || "", q);
        }
      })
      .catch(function () {
        typing.remove();
        addMessage("bot", "I could not reach the server right now. You can try again or message us on WhatsApp.");
        renderChips(DEFAULT_CHIPS);
      })
      .finally(function () {
        sendBtn.disabled = false;
        if (enqForm.hidden) chatInput.focus();
      });
  }

  fab.addEventListener("click", function () {
    if (panel.hidden) openPanel();
    else closePanel();
  });
  closeBtn.addEventListener("click", closePanel);
  resetBtn.addEventListener("click", resetChat);
  enqOpenBtn.addEventListener("click", function () {
    openEnquiry("", lastUserText);
  });
  enqCancelBtn.addEventListener("click", function () {
    enqForm.hidden = true;
    enqErr.hidden = true;
    chatInput.focus();
  });
  if (faqOpenBtn) {
    faqOpenBtn.addEventListener("click", openPanel);
  }
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && !panel.hidden) closePanel();
  });

  chatForm.addEventListener("submit", function (e) {
    e.preventDefault();
    sendQuestion(chatInput.value);
  });

  enqForm.addEventListener("submit", function (e) {
    e.preventDefault();
    enqErr.hidden = true;
    var payload = {
      name: enqName.value.trim(),
      email: enqEmail.value.trim(),
      service: enqService.value,
      message: enqMsg.value.trim(),
      source: "assistant"
    };
    enqSubmit.disabled = true;
    enqSubmit.textContent = "Sending...";
    fetch("/api/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    })
      .then(function (r) {
        return r.json().then(function (j) { return { ok: r.ok, body: j }; });
      })
      .then(function (res) {
        if (res.ok) {
          enqForm.reset();
          enqForm.hidden = true;
          addMessage(
            "bot",
            res.body.reply || "Thank you. Your enquiry has been saved and we will reply within two working days.",
            "ok"
          );
          renderChips(["What services do you offer?", "How does a project run?"]);
        } else {
          enqErr.textContent = res.body.error || "Please check your details and try again.";
          enqErr.hidden = false;
        }
      })
      .catch(function () {
        enqErr.textContent = "Could not reach the server. Please try again in a moment.";
        enqErr.hidden = false;
      })
      .finally(function () {
        enqSubmit.disabled = false;
        enqSubmit.textContent = "Send enquiry";
      });
  });

  resetChat();

  /* ---------- Live Automation Pipeline Simulator ---------- */
  var simSection = document.getElementById("simulator");
  if (!simSection) return;

  var simTabs = simSection.querySelectorAll(".sim-tab");
  var simNodes = simSection.querySelectorAll(".sim-node");
  var simConns = simSection.querySelectorAll(".sim-conn");
  var simRunBtn = document.getElementById("sim-run");
  var simResetBtn = document.getElementById("sim-reset");
  var simClearBtn = document.getElementById("sim-clear");
  var simProgress = document.getElementById("sim-progress");
  var simLog = document.getElementById("sim-log");
  var simLogDot = document.getElementById("sim-log-dot");

  // Hardcoded static SVG icon paths (safe inline markup, zero user input)
  var SIM_ICONS = {
    form: '<svg viewBox="0 0 24 24"><path d="M4 5h16v11H8l-4 4z"/></svg>',
    sheet: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M9 4v16"/></svg>',
    mail: '<svg viewBox="0 0 24 24"><path d="M4 6h16v12H4z"/><path d="M4 7l8 6 8-6"/></svg>',
    bell: '<svg viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>',
    calendar: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg>',
    check: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/></svg>',
    clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    doc: '<svg viewBox="0 0 24 24"><path d="M6 3h9l5 5v13H6z"/><path d="M14 3v6h6M9 13h6M9 17h4"/></svg>',
    send: '<svg viewBox="0 0 24 24"><path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4 20-7z"/></svg>',
    chart: '<svg viewBox="0 0 24 24"><path d="M4 20h16"/><rect x="6" y="11" width="3" height="7" rx="1"/><rect x="11" y="7" width="3" height="11" rx="1"/><rect x="16" y="4" width="3" height="14" rx="1"/></svg>'
  };

  // Three pre-built automation scenarios with realistic delays and execution logs
  var SIM_SCENARIOS = {
    lead: {
      name: "Website Lead Capture",
      steps: [
        {
          icon: "form",
          title: "Form Submitted",
          desc: "Visitor submits the website enquiry form with name, email, and project need.",
          runLog: "Webhook received new enquiry from /api/contact (source: website).",
          doneLog: "Payload validated (name, email, service, message).",
          delay: 700
        },
        {
          icon: "sheet",
          title: "Saved to CRM / Sheet",
          desc: "Details are validated, tagged by service, and logged as a new lead record.",
          runLog: "Auto-tagging enquiry and appending row to CRM / Google Sheet...",
          doneLog: "Lead saved with tags [website, quote-request].",
          delay: 800
        },
        {
          icon: "mail",
          title: "Instant Reply Sent",
          desc: "Customer immediately receives a polite confirmation email with next steps.",
          runLog: "Drafting and sending confirmation email to visitor...",
          doneLog: "Confirmation email delivered in 0.4s.",
          delay: 750
        },
        {
          icon: "bell",
          title: "Team Alerted",
          desc: "Your team gets an instant notification with the lead summary ready for follow-up.",
          runLog: "Pushing instant summary alert to WhatsApp & inbox...",
          doneLog: "Team notified — ready for personal follow-up.",
          delay: 700
        }
      ]
    },
    booking: {
      name: "Appointment Booking",
      steps: [
        {
          icon: "calendar",
          title: "Slot Requested",
          desc: "Client picks a preferred consultation date and time on your booking page.",
          runLog: "Received booking request for Tue, 11:00 AM IST.",
          doneLog: "Time slot checked and held for confirmation.",
          delay: 680
        },
        {
          icon: "check",
          title: "Calendar Synced",
          desc: "The system checks conflicts, creates the calendar event, and attaches a meeting link.",
          runLog: "Checking Google Calendar availability and creating event...",
          doneLog: "No conflicts found. Calendar invite & link generated.",
          delay: 820
        },
        {
          icon: "mail",
          title: "Invite Delivered",
          desc: "Both you and the client get the confirmation email with reschedule details.",
          runLog: "Sending calendar invite and prep notes to client...",
          doneLog: "Invite delivered to client and host calendars.",
          delay: 720
        },
        {
          icon: "clock",
          title: "Reminder Scheduled",
          desc: "Automated 24-hour and 1-hour WhatsApp/email reminders are queued automatically.",
          runLog: "Scheduling automated reminders (-24h and -1h)...",
          doneLog: "2 reminders queued — zero manual chasing required.",
          delay: 700
        }
      ]
    },
    invoice: {
      name: "Auto-Invoicing",
      steps: [
        {
          icon: "doc",
          title: "Invoice Generated",
          desc: "Once a project milestone completes, a formatted PDF invoice is created automatically.",
          runLog: "Milestone marked complete — compiling invoice #YK-1042...",
          doneLog: "PDF invoice generated with line items and due date.",
          delay: 740
        },
        {
          icon: "send",
          title: "Sent to Client",
          desc: "The invoice and payment link are emailed directly with a polite summary message.",
          runLog: "Sending invoice #YK-1042 and payment link to client...",
          doneLog: "Invoice delivered and read receipt enabled.",
          delay: 780
        },
        {
          icon: "clock",
          title: "Due Date Tracked",
          desc: "Unpaid invoices trigger gentle, scheduled reminders before and after the due date.",
          runLog: "Registering due-date watcher (+7d gentle nudge)...",
          doneLog: "Reminder workflow active until marked paid.",
          delay: 700
        },
        {
          icon: "chart",
          title: "Marked Paid & Reported",
          desc: "Payment receipt updates your ledger and feeds directly into the Monday sales report.",
          runLog: "Linking payment webhook to ledger and weekly report...",
          doneLog: "Ledger synced and Monday report updated.",
          delay: 720
        }
      ]
    }
  };

  var currentScenario = "lead";
  var simRunId = 0; // Incremented on reset/switch to cancel any in-flight run cleanly
  var simRunning = false;

  // Format current local time as HH:MM:SS for execution log timestamps
  function simTimestamp() {
    var d = new Date();
    return (
      String(d.getHours()).padStart(2, "0") +
      ":" +
      String(d.getMinutes()).padStart(2, "0") +
      ":" +
      String(d.getSeconds()).padStart(2, "0")
    );
  }

  function simSleep(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  // Append a timestamped line safely using textContent
  function simAppendLog(text, tone, customTime) {
    var line = document.createElement("div");
    line.className = "sim-log-line" + (tone ? " " + tone : "");
    var t = document.createElement("span");
    t.className = "sim-log-time";
    t.textContent = "[" + (customTime || simTimestamp()) + "]";
    var msg = document.createElement("span");
    msg.textContent = text;
    line.appendChild(t);
    line.appendChild(msg);
    simLog.appendChild(line);
    simLog.scrollTop = simLog.scrollHeight;
  }

  function simClearLog(message) {
    simLog.textContent = "";
    simAppendLog(
      message || 'Select a scenario and click "Run Live Flow" to watch the pipeline execute.',
      "is-muted",
      "ready"
    );
  }

  function simResetNodes() {
    simNodes.forEach(function (node) {
      node.classList.remove("is-active", "is-done");
      var badge = node.querySelector("[data-status]");
      if (badge) badge.textContent = "Idle";
    });
    simConns.forEach(function (conn) {
      conn.classList.remove("is-lit");
    });
    simLogDot.classList.remove("is-running", "is-done");
    simProgress.textContent = "Ready · 0 / 4 steps completed";
  }

  // Populate the 4 pipeline cards for the selected scenario
  function simRenderScenario(key) {
    var scenario = SIM_SCENARIOS[key];
    if (!scenario) return;
    currentScenario = key;
    simTabs.forEach(function (tab) {
      var selected = tab.getAttribute("data-scenario") === key;
      tab.classList.toggle("is-selected", selected);
      tab.setAttribute("aria-pressed", String(selected));
    });
    scenario.steps.forEach(function (step, idx) {
      var node = simNodes[idx];
      if (!node) return;
      var ico = node.querySelector(".sim-node-ico");
      var h3 = node.querySelector("h3");
      var p = node.querySelector("p");
      if (ico && SIM_ICONS[step.icon]) ico.innerHTML = SIM_ICONS[step.icon];
      if (h3) h3.textContent = step.title;
      if (p) p.textContent = step.desc;
    });
    simResetNodes();
    simRunBtn.disabled = false;
    simRunBtn.textContent = "▶ Run Live Flow";
    simClearLog('Scenario "' + scenario.name + '" loaded. Click "Run Live Flow" to start.');
  }

  // Cancel any active run and reset pipeline visual state
  function simReset() {
    simRunId += 1;
    simRunning = false;
    simResetNodes();
    simRunBtn.disabled = false;
    simRunBtn.textContent = "▶ Run Live Flow";
    simClearLog('Pipeline reset. Click "Run Live Flow" to execute "' + SIM_SCENARIOS[currentScenario].name + '".');
  }

  // Sequentially execute the 4 pipeline nodes with async/await delays
  async function simRunFlow() {
    if (simRunning) return;
    var scenario = SIM_SCENARIOS[currentScenario];
    if (!scenario) return;

    var thisRun = ++simRunId;
    var startedAt = Date.now();
    simRunning = true;
    simResetNodes();
    simRunBtn.disabled = true;
    simRunBtn.textContent = "Running...";
    simLogDot.classList.add("is-running");
    simLog.textContent = "";
    simAppendLog('Starting "' + scenario.name + '" pipeline...', "is-active");

    for (var i = 0; i < scenario.steps.length; i++) {
      if (thisRun !== simRunId) return; // Cancelled by reset or scenario switch
      var step = scenario.steps[i];
      var node = simNodes[i];
      var badge = node.querySelector("[data-status]");

      node.classList.add("is-active");
      if (badge) badge.textContent = "Running";
      simProgress.textContent = "Running step " + (i + 1) + " / 4: " + step.title + "...";
      simAppendLog("Step 0" + (i + 1) + " — " + step.runLog, "is-active");

      await simSleep(step.delay);
      if (thisRun !== simRunId) return;

      node.classList.remove("is-active");
      node.classList.add("is-done");
      if (badge) badge.textContent = "Done";
      if (i < simConns.length) {
        simConns[i].classList.add("is-lit");
      }
      simProgress.textContent = "Completed " + (i + 1) + " / 4 steps";
      simAppendLog("Step 0" + (i + 1) + " complete — " + step.doneLog, "is-ok");

      if (i < scenario.steps.length - 1) {
        await simSleep(220);
        if (thisRun !== simRunId) return;
      }
    }

    var elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
    simLogDot.classList.remove("is-running");
    simLogDot.classList.add("is-done");
    simProgress.textContent = "Completed · 4 / 4 steps in " + elapsed + "s";
    simAppendLog(
      'Workflow "' + scenario.name + '" finished automatically in ' + elapsed + "s (0 manual steps).",
      "is-ok"
    );
    simRunning = false;
    simRunBtn.disabled = false;
    simRunBtn.textContent = "↻ Run Again";
  }

  simTabs.forEach(function (tab) {
    tab.addEventListener("click", function () {
      var key = tab.getAttribute("data-scenario");
      if (key === currentScenario && !simRunning) return;
      simRunId += 1;
      simRunning = false;
      simRenderScenario(key);
    });
  });

  simRunBtn.addEventListener("click", simRunFlow);
  simResetBtn.addEventListener("click", simReset);
  simClearBtn.addEventListener("click", function () {
    simClearLog("Log cleared.");
  });

  /* ---------- Pricing package selection -> smooth scroll + pre-fill #contact ---------- */
  document.querySelectorAll(".js-pkg-select").forEach(function (link) {
    link.addEventListener("click", function (e) {
      e.preventDefault();
      var service = link.getAttribute("data-service") || "";
      var pkgName = link.getAttribute("data-package") || "";

      // Pre-select matching service radio (also spins the wheel selector automatically)
      if (service) {
        var radio = form.querySelector('input[name="svc"][value="' + service + '"]');
        if (radio) radio.checked = true;
      }

      // Pre-fill enquiry message only if the user has not typed one yet
      if (pkgName && !form.msg.value.trim()) {
        form.msg.value = "Hi YUKTRIX, I am interested in the " + pkgName + " package.";
      }

      // Navigate to #contact view and smoothly scroll to the enquiry form
      if (location.hash !== "#contact") {
        location.hash = "#contact";
      }
      setTimeout(function () {
        var target = document.getElementById("enq") || document.getElementById("p-contact");
        if (target) target.scrollIntoView({ behavior: "smooth", block: "center" });
        if (form.name) form.name.focus({ preventScroll: true });
      }, 60);
    });
  });

  /* ---------- Interactive FAQ Accordion ---------- */
  var faqItems = document.querySelectorAll("#yk-faq-list .yk-faq-item");
  faqItems.forEach(function (item) {
    var trigger = item.querySelector(".yk-faq-trigger");
    if (!trigger) return;
    trigger.addEventListener("click", function () {
      var willOpen = !item.classList.contains("is-open");
      faqItems.forEach(function (other) {
        var otherBtn = other.querySelector(".yk-faq-trigger");
        other.classList.remove("is-open");
        if (otherBtn) otherBtn.setAttribute("aria-expanded", "false");
      });
      if (willOpen) {
        item.classList.add("is-open");
        trigger.setAttribute("aria-expanded", "true");
      }
    });
  });
})();
