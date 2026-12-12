/* AI 비서실 대시보드 — 피클 AI · 메타 뮤즈 3자 대화 */
(function () {
  "use strict";

  var CONFIG = Object.assign(
    { GOOGLE_CLIENT_ID: "", RELAY_URL: "" },
    window.AI_OFFICE_CONFIG || {}
  );

  var SESSION_KEY = "ai-office.session";
  var EMAIL_KEY = "ai-office.email";
  var TURNS_KEY = "ai-office.meetingTurns";

  var POLL_MS = { desk: 25000, room: 28000 };
  var TURNS_OPTIONS = [4, 6, 8];

  var NAME = { me: "나", pickle: "피클AI", muse: "메타 뮤즈" };
  var AVATAR = { me: "나", pickle: "피", muse: "뮤" };

  var IS_DEMO = new URLSearchParams(window.location.search).get("demo") === "1";

  // ---------------------------------------------------------------- utils
  function $(id) {
    return document.getElementById(id);
  }

  function safeGet(key) {
    try {
      return window.sessionStorage.getItem(key);
    } catch (err) {
      return null;
    }
  }

  function safeSet(key, value) {
    try {
      window.sessionStorage.setItem(key, value);
    } catch (err) {
      /* 저장이 막힌 브라우저에서는 메모리 값만 쓴다 */
    }
  }

  function safeRemove(key) {
    try {
      window.sessionStorage.removeItem(key);
    } catch (err) {
      /* noop */
    }
  }

  function getToken() {
    return safeGet(SESSION_KEY) || "";
  }

  function formatTime(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    try {
      return d.toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });
    } catch (err) {
      return "";
    }
  }

  function sortByCreated(items) {
    return items.slice().sort(function (a, b) {
      return String(a.created_at || "").localeCompare(String(b.created_at || ""));
    });
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  // ---------------------------------------------------------------- state
  var state = {
    tab: "desk",
    target: "pickle",
    deskItems: [],
    feed: [],
    tidy: false,
    pollTimer: null,
    busy: false,
    composers: [],
    started: false,
    unauthorizedShown: false,
  };

  var demoFeed = [];

  // ---------------------------------------------------------------- api
  function relayBase() {
    return String(CONFIG.RELAY_URL || "").replace(/\/+$/, "");
  }

  function configReady() {
    return (
      relayBase().length > 0 &&
      relayBase().indexOf("YOUR-RELAY") === -1 &&
      String(CONFIG.GOOGLE_CLIENT_ID || "").indexOf("YOUR_GOOGLE") === -1
    );
  }

  function handleUnauthorized() {
    if (state.unauthorizedShown) return;
    state.unauthorizedShown = true;
    clearSession();
    showLogin("세션이 만료됐어요. 다시 로그인해 주세요.");
  }

  function api(path, options) {
    options = options || {};
    var method = options.method || "GET";
    var auth = options.auth || "session";
    if (IS_DEMO) return Promise.reject(new Error("demo"));
    var base = relayBase();
    if (!base) return Promise.reject(new Error("RELAY_URL이 설정되지 않았어요."));

    var headers = {};
    if (auth === "session") headers["Authorization"] = "Bearer " + getToken();
    if (options.body !== undefined) headers["Content-Type"] = "application/json";

    return fetch(base + path, {
      method: method,
      headers: headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    }).then(function (res) {
      if (res.status === 401 && auth !== "none") {
        handleUnauthorized();
        throw new Error("unauthorized");
      }
      return res
        .json()
        .catch(function () {
          return {};
        })
        .then(function (data) {
          if (!res.ok) {
            var detail = data && data.detail;
            var msg =
              typeof detail === "string"
                ? detail
                : "요청을 처리하지 못했어요 (" + res.status + ")";
            throw new Error(msg);
          }
          return data;
        });
    });
  }

  // ---------------------------------------------------------------- 세션
  function clearSession() {
    safeRemove(SESSION_KEY);
    safeRemove(EMAIL_KEY);
  }

  function showLogin(note) {
    $("app-screen").hidden = true;
    $("login-screen").hidden = false;
    if (note !== undefined && note !== null) $("login-note").textContent = note;
    stopPolling();
  }

  function enterApp(email) {
    $("login-screen").hidden = true;
    $("app-screen").hidden = false;
    $("user-email").textContent = email || "";
    if (IS_DEMO) {
      $("demo-badge").hidden = false;
      $("logout-btn").hidden = true;
    }
    if (!state.started) {
      state.started = true;
      initComposers();
    }
    seedDesk();
    renderDesk(true);
    renderRoom(true);
    updateStatus();
    refresh(state.tab);
  }

  function seedDesk() {
    var singles = demoFeed.filter(function (item) {
      return !item.meeting_id;
    });
    state.deskItems = sortByCreated(singles);
  }

  // ---------------------------------------------------------------- 렌더
  function parseMeetingText(item) {
    var raw = String(item.message || "");
    var match = raw.match(/^\[자동 회의\s*(\d+)\s*\/\s*(\d+)\]\s*(?:주제\s*[:：]\s*)?/);
    if (match) {
      return {
        text: raw.slice(match[0].length),
        turn: Number(match[1]) || Number(item.turn_index) || 1,
        max: Number(match[2]) || Number(item.max_turns) || 1,
      };
    }
    return {
      text: raw,
      turn: Number(item.turn_index) || 1,
      max: Number(item.max_turns) || 1,
    };
  }

  function speakerOf(source) {
    return source === "pickle" ? "pickle" : "muse";
  }

  function speakerName(source) {
    return source === "pickle" ? NAME.pickle : NAME.muse;
  }

  function avatarNode(kind) {
    return el("div", "avatar avatar-" + kind, AVATAR[kind]);
  }

  function bubbleRow(kind, name, time, text, chipText) {
    var row = el("div", "msg" + (kind === "me" ? " me" : ""));
    row.appendChild(avatarNode(kind));

    var body = el("div", "msg-body");
    var meta = el("div", "msg-meta");
    if (kind !== "me") meta.appendChild(el("span", "msg-name", name));
    if (chipText) meta.appendChild(el("span", "chip", chipText));
    if (time) meta.appendChild(el("span", "msg-time", formatTime(time)));
    body.appendChild(meta);

    body.appendChild(el("div", "bubble bubble-" + kind, text));
    row.appendChild(body);
    return row;
  }

  function relayBadge(item) {
    var turn = Number(item.turn_index) || 1;
    var max = Number(item.max_turns) || 1;
    var badge = el(
      "div",
      "relay-badge",
      "🤝 회의 " + turn + "/" + max + " · " + speakerName(item.source) + "에게 전달 중"
    );
    return badge;
  }

  function itemNodes(item) {
    var frag = document.createDocumentFragment();
    var parsed = parseMeetingText(item);
    var isRelayTurn = (Number(item.turn_index) || 1) >= 2;

    if (isRelayTurn) {
      frag.appendChild(relayBadge(item));
    } else {
      var chip =
        Number(item.max_turns) >= 2 ? "🤝 " + parsed.turn + "/" + parsed.max : "";
      frag.appendChild(bubbleRow("me", NAME.me, item.created_at, parsed.text, chip));
    }

    if (item.status === "done" && item.reply) {
      var kind = speakerOf(item.source);
      frag.appendChild(
        bubbleRow(kind, speakerName(item.source), item.replied_at, item.reply)
      );
    }
    return frag;
  }

  function emptyState(icon, title, sub) {
    var box = el("div", "empty");
    box.appendChild(el("div", "empty-icon", icon));
    box.appendChild(el("p", "empty-title", title));
    box.appendChild(el("p", "empty-sub", sub));
    return box;
  }

  function nearBottom(node) {
    return node.scrollHeight - node.scrollTop - node.clientHeight < 80;
  }

  function renderDesk(forceBottom) {
    var thread = $("desk-thread");
    var stick = forceBottom === true || nearBottom(thread);
    thread.innerHTML = "";
    var items = sortByCreated(state.deskItems);
    if (!items.length) {
      thread.appendChild(
        emptyState("🗂️", "아직 지시가 없어요", "아래에 질문을 적으면 피클AI가 답해요.")
      );
    } else {
      items.forEach(function (item) {
        thread.appendChild(itemNodes(item));
      });
    }
    if (stick) thread.scrollTop = thread.scrollHeight;
    updateRoomDot();
  }

  function renderRoom(forceBottom) {
    var thread = $("room-thread");
    var stick = forceBottom === true || nearBottom(thread);
    thread.innerHTML = "";
    updateTidyStrip(0, 0);
    var items = sortByCreated(state.feed);
    if (!items.length) {
      thread.appendChild(
        emptyState(
          "🤝",
          "회의실이 비어 있어요",
          "1회 질문은 피클AI가, 자동 회의는 두 AI가 번갈아 답해요."
        )
      );
    } else {
      var hiddenItems = 0;
      var hiddenBadges = 0;
      if (state.tidy) {
        // 정리 모드: 중계 뱃지(2턴 이후 프롬프트)를 접고, 최근 8개만 남긴다.
        hiddenBadges = items.filter(function (item) {
          return (Number(item.turn_index) || 1) >= 2;
        }).length;
        items = items.filter(function (item) {
          return (Number(item.turn_index) || 1) < 2;
        });
        if (items.length > 8) {
          hiddenItems = items.length - 8;
          items = items.slice(-8);
        }
      }
      updateTidyStrip(hiddenItems, hiddenBadges);
      items.forEach(function (item) {
        thread.appendChild(itemNodes(item));
      });
    }
    if (stick) thread.scrollTop = thread.scrollHeight;
    updateRoomDot();
  }

  function updateTidyStrip(hiddenItems, hiddenBadges) {
    var strip = $("tidy-strip");
    if (!state.tidy || (hiddenItems === 0 && hiddenBadges === 0)) {
      strip.hidden = true;
      strip.textContent = "";
      return;
    }
    var note = [];
    if (hiddenBadges > 0) note.push("중계 뱃지 " + hiddenBadges + "개");
    if (hiddenItems > 0) note.push("이전 대화 " + hiddenItems + "개");
    strip.textContent = note.join(" · ") + "를 접어 뒀어요";
    strip.hidden = false;
  }

  function updateRoomDot() {
    var pending = state.feed.some(function (item) {
      return item.status === "pending";
    });
    $("room-dot").hidden = !pending || state.tab === "room";
  }

  // ---------------------------------------------------------------- 상태 바
  function setStatus(panel, text) {
    var bar = $(panel + "-status");
    if (!text) {
      bar.hidden = true;
      return;
    }
    $(panel + "-status-text").textContent = text;
    bar.hidden = false;
  }

  function updateStatus() {
    var deskPending = state.deskItems.filter(function (i) {
      return i.status === "pending";
    });
    var roomPending = state.feed.filter(function (i) {
      return i.status === "pending";
    });

    if (deskPending.length) {
      var meeting = deskPending.filter(function (i) {
        return i.meeting_id;
      })[0];
      setStatus(
        "desk",
        meeting
          ? "🤝 회의 " +
              meeting.turn_index +
              "/" +
              meeting.max_turns +
              " · 다음 답변을 기다려요"
          : "다음 답변을 기다려요 · 25초마다 확인해요"
      );
    } else {
      setStatus("desk", "");
    }

    if (roomPending.length) {
      var next = roomPending[0];
      setStatus(
        "room",
        next.meeting_id
          ? "🤝 회의 " +
              next.turn_index +
              "/" +
              next.max_turns +
              " · 다음 답변을 기다려요"
          : "다음 답변을 기다려요 · 28초마다 확인해요"
      );
    } else {
      setStatus("room", "");
    }
  }

  function setConnError(panel, message) {
    var node = $("conn-error-" + panel);
    if (!node) return;
    node.textContent = message || "";
    node.hidden = !message;
  }

  // ---------------------------------------------------------------- 폴링
  function stopPolling() {
    if (state.pollTimer) {
      window.clearTimeout(state.pollTimer);
      state.pollTimer = null;
    }
  }

  function schedulePoll() {
    stopPolling();
    if (IS_DEMO || document.hidden || !getToken()) return;
    var tab = state.tab;
    state.pollTimer = window.setTimeout(function () {
      refresh(tab);
    }, POLL_MS[tab]);
  }

  function quickPoll(tab, delay) {
    if (IS_DEMO) return;
    window.setTimeout(function () {
      if (state.tab === tab) refresh(tab);
    }, delay);
  }

  function refresh(tab) {
    if (IS_DEMO) return;
    stopPolling();
    var job = tab === "room" ? refreshRoom() : refreshDesk();
    job
      .then(function () {
        setConnError(tab, "");
      })
      .catch(function (err) {
        if (err && err.message === "unauthorized") return;
        setConnError(tab, "연결이 잠시 끊겼어요. 다시 시도할게요.");
      })
      .then(function () {
        if (state.tab === tab) schedulePoll();
      });
  }

  function refreshDesk() {
    return api("/api/muse-chat/replies")
      .then(function (data) {
        var replies = (data && data.items) || [];
        if (!replies.length) return null;
        replies.forEach(function (item) {
          mergeDeskItem(item);
        });
        renderDesk();
        updateStatus();
        var ids = replies.map(function (item) {
          return item.id;
        });
        return api("/api/muse-chat/ack", { method: "POST", body: { ids: ids } }).catch(
          function () {
            /* 확인 실패는 다음 폴링에서 다시 시도한다 */
          }
        );
      });
  }

  function mergeDeskItem(item) {
    if (!item || !item.id) return;
    var found = false;
    for (var i = 0; i < state.deskItems.length; i += 1) {
      if (state.deskItems[i].id === item.id) {
        state.deskItems[i] = item;
        found = true;
        break;
      }
    }
    if (!found && !item.meeting_id) {
      state.deskItems.push(item);
    }
    mergeFeedItem(item);
  }

  function mergeFeedItem(item) {
    for (var i = 0; i < state.feed.length; i += 1) {
      if (state.feed[i].id === item.id) {
        state.feed[i] = item;
        return;
      }
    }
    state.feed.push(item);
  }

  function refreshRoom() {
    return api("/api/agent-chat/feed").then(function (data) {
      state.feed = sortByCreated((data && data.items) || []);
      renderRoom();
      updateStatus();
    });
  }

  // ---------------------------------------------------------------- 전송
  function send(composer) {
    if (IS_DEMO) {
      toast("데모 화면에서는 전송되지 않아요.");
      return;
    }
    var text = composer.input.value.trim();
    if (!text || state.busy) return;

    var turns = composer.mode === "meeting" ? composer.turns : 1;
    var target = composer.context === "room" ? "agent-room" : state.target;

    state.busy = true;
    composer.setBusy(true);

    api("/api/muse-chat/send", {
      method: "POST",
      body: { message: text, target: target, meeting_turns: turns },
    })
      .then(function (data) {
        var item = data.item;
        composer.clear();
        if (turns >= 2) {
          state.feed.push(item);
          switchTab("room");
          updateStatus();
          toast("자동 회의를 시작했어요. 에이전트 채팅방에서 이어집니다.");
          refresh("room");
          quickPoll("room", 5000);
        } else if (composer.context === "desk") {
          state.deskItems.push(item);
          renderDesk();
          updateStatus();
          refresh("desk");
          quickPoll("desk", 5000);
        } else {
          state.feed.push(item);
          renderRoom();
          updateStatus();
          refresh("room");
          quickPoll("room", 5000);
        }
      })
      .catch(function (err) {
        if (err && err.message !== "unauthorized") toast(err.message);
      })
      .then(function () {
        state.busy = false;
        composer.setBusy(false);
      });
  }

  // ---------------------------------------------------------------- 컴포저
  function helperText(mode, target, turns) {
    if (mode === "meeting") {
      return "두 AI가 " + turns + "턴 동안 번갈아 의견을 내요. 마지막 턴이 정리예요.";
    }
    if (target === "pickle") return "피클AI에게 한 번만 물어봐요. 답변은 25초마다 확인합니다.";
    return "메타 뮤즈에게 한 번만 지시해요. 답변은 25초마다 확인합니다.";
  }

  function placeholderText(mode, target, turns) {
    if (mode === "meeting") return turns + "턴 자동 회의로 논의할 주제를 적어 주세요";
    if (target === "pickle") return "피클AI에게 물어볼 내용을 적어 주세요";
    return "메타 뮤즈에게 지시할 내용을 적어 주세요";
  }

  function Composer(root) {
    var self = this;
    self.root = root;
    self.context = root.getAttribute("data-context");
    self.mode = "single";
    self.turns = TURNS_OPTIONS.indexOf(Number(safeGet(TURNS_KEY))) !== -1
      ? Number(safeGet(TURNS_KEY))
      : 4;

    self.modeButtons = Array.prototype.slice.call(root.querySelectorAll("[data-mode]"));
    self.turnRow = root.querySelector("[data-turn-row]");
    self.turnPills = Array.prototype.slice.call(root.querySelectorAll("[data-turns]"));
    self.helper = root.querySelector("[data-helper]");
    self.form = root.querySelector("[data-form]");
    self.input = root.querySelector("[data-input]");
    self.sendBtn = root.querySelector("[data-send]");

    self.modeButtons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        self.setMode(btn.getAttribute("data-mode"));
      });
    });

    self.turnPills.forEach(function (pill) {
      pill.addEventListener("click", function () {
        self.setTurns(Number(pill.getAttribute("data-turns")));
      });
    });

    self.form.addEventListener("submit", function (event) {
      event.preventDefault();
      send(self);
    });

    self.input.addEventListener("keydown", function (event) {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        send(self);
      }
    });

    self.input.addEventListener("input", function () {
      self.autosize();
    });

    self.sync();
  }

  Composer.prototype.autosize = function () {
    var node = this.input;
    node.style.height = "auto";
    node.style.height = Math.min(node.scrollHeight, 104) + "px";
  };

  Composer.prototype.setMode = function (mode) {
    this.mode = mode === "meeting" ? "meeting" : "single";
    this.sync();
  };

  Composer.prototype.setTurns = function (turns) {
    if (TURNS_OPTIONS.indexOf(turns) === -1) return;
    this.turns = turns;
    safeSet(TURNS_KEY, String(turns));
    // 두 입력창이 같은 턴 수를 보여 주도록 맞춘다.
    state.composers.forEach(function (other) {
      if (other !== this && other.turns !== turns) {
        other.turns = turns;
        other.sync();
      }
    }, this);
    this.sync();
  };

  Composer.prototype.sync = function () {
    var self = this;
    self.modeButtons.forEach(function (btn) {
      var active = btn.getAttribute("data-mode") === self.mode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });
    self.turnRow.hidden = self.mode !== "meeting";
    self.turnPills.forEach(function (pill) {
      var active = Number(pill.getAttribute("data-turns")) === self.turns;
      pill.classList.toggle("is-active", active);
      pill.setAttribute("aria-pressed", active ? "true" : "false");
    });
    var target = self.context === "room" ? "agent-room" : state.target;
    self.helper.textContent = helperText(self.mode, target, self.turns);
    self.input.setAttribute("placeholder", placeholderText(self.mode, target, self.turns));
    self.autosize();
  };

  Composer.prototype.clear = function () {
    this.input.value = "";
    this.autosize();
    this.input.focus();
  };

  Composer.prototype.setBusy = function (busy) {
    this.sendBtn.disabled = busy;
  };

  function initComposers() {
    state.composers = Array.prototype.slice
      .call(document.querySelectorAll("[data-composer]"))
      .map(function (root) {
        return new Composer(root);
      });
  }

  function syncComposers() {
    state.composers.forEach(function (composer) {
      composer.sync();
    });
  }

  // ---------------------------------------------------------------- 탭
  function switchTab(tab) {
    if (tab !== "desk" && tab !== "room") return;
    state.tab = tab;

    [["desk", "tab-desk", "panel-desk"], ["room", "tab-room", "panel-room"]].forEach(
      function (row) {
        var active = row[0] === tab;
        $(row[1]).classList.toggle("is-active", active);
        $(row[1]).setAttribute("aria-selected", active ? "true" : "false");
        $(row[2]).classList.toggle("is-active", active);
        $(row[2]).hidden = !active;
      }
    );

    if (tab === "room") {
      renderRoom(true);
    } else {
      renderDesk(true);
    }
    updateStatus();
    updateRoomDot();
    refresh(tab);
  }

  // ---------------------------------------------------------------- 토스트
  var toastTimer = null;
  function toast(message) {
    var node = $("toast");
    node.textContent = message;
    node.hidden = false;
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      node.hidden = true;
    }, 3200);
  }

  // ---------------------------------------------------------------- 로그인
  function initGoogle() {
    if (!configReady()) {
      $("gsi-button").hidden = true;
      $("login-note").textContent =
        "config.js 의 GOOGLE_CLIENT_ID 와 RELAY_URL 을 먼저 채워 주세요.";
      return;
    }
    var tries = 0;
    (function mount() {
      tries += 1;
      if (window.google && window.google.accounts && window.google.accounts.id) {
        window.google.accounts.id.initialize({
          client_id: CONFIG.GOOGLE_CLIENT_ID,
          callback: onCredential,
          auto_select: false,
          ux_mode: "popup",
        });
        window.google.accounts.id.renderButton($("gsi-button"), {
          theme: "outline",
          size: "large",
          shape: "pill",
          text: "signin_with",
          locale: "ko",
          width: 278,
        });
        return;
      }
      if (tries < 40) window.setTimeout(mount, 250);
      else
        $("login-note").textContent =
          "Google 로그인 스크립트를 불러오지 못했어요. 네트워크를 확인해 주세요.";
    })();
  }

  function onCredential(response) {
    if (!response || !response.credential) return;
    api("/api/auth/google", {
      method: "POST",
      auth: "none",
      body: { id_token: response.credential },
    })
      .then(function (data) {
        safeSet(SESSION_KEY, data.token);
        safeSet(EMAIL_KEY, data.email || "");
        state.unauthorizedShown = false;
        enterApp(data.email || "");
      })
      .catch(function (err) {
        $("login-note").textContent = "로그인하지 못했어요: " + err.message;
      });
  }

  function logout() {
    clearSession();
    state.deskItems = [];
    state.feed = [];
    showLogin("로그아웃했어요.");
  }

  // ---------------------------------------------------------------- 데모
  function buildDemoFeed() {
    var base = Date.now() - 52 * 60 * 1000;
    function at(min) {
      return new Date(base + min * 60 * 1000).toISOString();
    }
    var items = [
      {
        id: "demo-q1",
        message: "이번 주 수원 권선구 신규 분양 광고, 어떤 소재가 좋을까?",
        source: "pickle",
        status: "done",
        reply:
          "30~40대 실수요자면 '실입주 가능일 + 분양가'를 첫 3초에 보여 주는 세로형 영상이 반응이 좋아. 자막은 15자 안으로 끊고, 랜딩 첫 화면에 잔여 세대 수를 넣어 줘.",
        created_at: at(0),
        replied_at: at(3),
        acked: true,
        meeting_id: null,
        topic: "이번 주 수원 권선구 신규 분양 광고, 어떤 소재가 좋을까?",
        turn_index: 1,
        max_turns: 1,
        turns_left: 0,
      },
      {
        id: "demo-m1",
        message: "[자동 회의 1/4] 12월 분양 랜딩 페이지 전환율 올리기",
        source: "agent-room",
        status: "done",
        reply:
          "상단에 핵심 혜택 3개를 아이콘으로 먼저 배치하고, 상담 신청 폼은 스크롤 없이 보이게 1단으로 줄이는 안을 제안해.",
        created_at: at(12),
        replied_at: at(13),
        acked: true,
        meeting_id: "demo-meet",
        topic: "12월 분양 랜딩 페이지 전환율 올리기",
        turn_index: 1,
        max_turns: 4,
        turns_left: 3,
      },
      {
        id: "demo-m2",
        message:
          "[자동 회의 2/4] 12월 분양 랜딩 페이지 전환율 올리기\n\n[직전 의견]\n상단에 핵심 혜택 3개를 아이콘으로 먼저 배치하고, 상담 신청 폼은 스크롤 없이 보이게 1단으로 줄이는 안을 제안해.",
        source: "pickle",
        status: "done",
        reply:
          "폼을 줄이는 건 찬성인데 분양가와 일정이 먼저 보여야 이탈이 줄어. 히어로에 '분양가 3.8억부터'를 크게 넣고, 폼은 하단 고정 바로 바꾸자.",
        created_at: at(14),
        replied_at: at(16),
        acked: true,
        meeting_id: "demo-meet",
        topic: "12월 분양 랜딩 페이지 전환율 올리기",
        turn_index: 2,
        max_turns: 4,
        turns_left: 2,
      },
      {
        id: "demo-m3",
        message:
          "[자동 회의 3/4] 12월 분양 랜딩 페이지 전환율 올리기\n\n[직전 의견]\n폼을 줄이는 건 찬성인데 분양가와 일정이 먼저 보여야 이탈이 줄어. 히어로에 '분양가 3.8억부터'를 크게 넣고, 폼은 하단 고정 바로 바꾸자.",
        source: "agent-room",
        status: "done",
        reply:
          "고정 바는 모바일에서 시야를 가려. 대신 첫 화면에 '상담 신청' 버튼 하나만 두고, 누르면 폼 레이어가 뜨는 방식이 좋아.",
        created_at: at(18),
        replied_at: at(20),
        acked: true,
        meeting_id: "demo-meet",
        topic: "12월 분양 랜딩 페이지 전환율 올리기",
        turn_index: 3,
        max_turns: 4,
        turns_left: 1,
      },
      {
        id: "demo-m4",
        message:
          "[자동 회의 4/4] 12월 분양 랜딩 페이지 전환율 올리기\n\n[직전 의견]\n고정 바는 모바일에서 시야를 가려. 대신 첫 화면에 '상담 신청' 버튼 하나만 두고, 누르면 폼 레이어가 뜨는 방식이 좋아.",
        source: "pickle",
        status: "done",
        reply:
          "좋아. 첫 화면은 분양가 + 잔여 세대 + 버튼 하나로 정리하고, 폼 레이어는 이름·연락처·방문 희망일 3개만 받자. 이 조합으로 A/B 테스트 진행하면 돼.",
        created_at: at(22),
        replied_at: at(24),
        acked: true,
        meeting_id: "demo-meet",
        topic: "12월 분양 랜딩 페이지 전환율 올리기",
        turn_index: 4,
        max_turns: 4,
        turns_left: 0,
      },
      {
        id: "demo-q2",
        message: "경쟁 단지 광고 문안 3개만 조사해서 정리해 줘",
        source: "agent-room",
        status: "pending",
        reply: null,
        created_at: at(26),
        replied_at: null,
        acked: false,
        meeting_id: null,
        topic: "경쟁 단지 광고 문안 3개만 조사해서 정리해 줘",
        turn_index: 1,
        max_turns: 1,
        turns_left: 0,
      },
    ];
    return items;
  }

  // ---------------------------------------------------------------- 시작
  function bind() {
    Array.prototype.slice.call(document.querySelectorAll(".tab")).forEach(function (btn) {
      btn.addEventListener("click", function () {
        switchTab(btn.getAttribute("data-tab"));
      });
    });

    Array.prototype.slice
      .call(document.querySelectorAll("#target-select [data-target]"))
      .forEach(function (btn) {
        btn.addEventListener("click", function () {
          state.target = btn.getAttribute("data-target");
          Array.prototype.slice
            .call(document.querySelectorAll("#target-select [data-target]"))
            .forEach(function (other) {
              var active = other === btn;
              other.classList.toggle("is-active", active);
              other.setAttribute("aria-pressed", active ? "true" : "false");
            });
          syncComposers();
        });
      });

    $("logout-btn").addEventListener("click", logout);

    $("tidy-btn").addEventListener("click", function () {
      state.tidy = !state.tidy;
      var btn = $("tidy-btn");
      btn.setAttribute("aria-pressed", state.tidy ? "true" : "false");
      btn.textContent = state.tidy ? "되돌리기" : "정리";
      renderRoom(true);
    });

    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && !IS_DEMO && getToken()) refresh(state.tab);
    });
  }

  function boot() {
    bind();
    if (IS_DEMO) {
      demoFeed = buildDemoFeed();
      state.feed = demoFeed.slice();
      enterApp("demo@ai-office");
      return;
    }
    initGoogle();
    if (!getToken()) {
      showLogin();
      return;
    }
    api("/api/agent-chat/feed")
      .then(function (data) {
        state.feed = sortByCreated((data && data.items) || []);
        state.unauthorizedShown = false;
        enterApp(safeGet(EMAIL_KEY) || "");
      })
      .catch(function (err) {
        if (err && err.message === "unauthorized") return;
        showLogin(err && err.message ? err.message : "릴레이에 연결하지 못했어요.");
      });
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
