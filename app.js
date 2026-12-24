/* global fetch */
;(function () {
  'use strict'

  /* ==================== 常量 ==================== */
  var LS = {
    api: 'bar.apiBase',
    token: 'bar.token',
    name: 'bar.shopName'
  }

  var WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

  // 预填的接口地址（可在登录页修改）
  var DEFAULT_API = 'https://cloud1-d7gm9inhf37645d61-1539516430.ap-shanghai.app.tcloudbase.com/api'

  var state = {
    view: 'sessions',
    sessions: null,
    shopStatus: null,
    menu: { categories: [], items: [] },
    menuCat: 'all',
    settings: null,
    pushPublicKey: '',
    unread: 0
  }

  /* ==================== 工具 ==================== */
  function $(sel) {
    return document.querySelector(sel)
  }

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    })
  }

  function weekdayOf(dateStr) {
    var d = new Date(dateStr + 'T00:00:00')
    return isNaN(d.getTime()) ? '' : WEEK[d.getDay()]
  }

  var toastTimer = null
  function toast(msg, type) {
    var t = document.getElementById('toast')
    t.textContent = msg
    t.className = 'show' + (type === 'error' ? ' error' : '')
    clearTimeout(toastTimer)
    toastTimer = setTimeout(function () {
      t.className = ''
    }, 2400)
  }

  /* ==================== 接口 ==================== */
  function api(action, payload) {
    var body = { action: action, payload: Object.assign({}, payload || {}, { token: localStorage.getItem(LS.token) || '' }) }
    return fetch(localStorage.getItem(LS.api), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
      .then(function (res) {
        if (res.status === 413) throw new Error('图片太大，平台拒收，换一张小一点的')
        if (!res.ok) throw new Error('接口返回 HTTP ' + res.status)
        return res.text()
      })
      .then(function (text) {
        var json
        try {
          json = JSON.parse(text)
        } catch (e) {
          throw new Error(
            '接口返回的不是数据，可能是腾讯云「测试域名提示页」。请先在浏览器点「确定访问」，或在控制台配置 HTTP 访问服务路由 /api。'
          )
        }
        if (json && json.ok) return json.data
        if (json && json.code === 'UNAUTHORIZED') {
          logout()
          throw new Error('登录已过期，请重新登录')
        }
        throw new Error((json && json.message) || '请求失败')
      })
  }

  /* ==================== 登录 ==================== */
  function doLogin() {
    var base = ($('#apiBase').value || DEFAULT_API).trim()
    var pwd = $('#password').value

    if (!base) {
      toast('请填写接口地址', 'error')
      return
    }
    if (!/^https?:\/\//.test(base)) {
      toast('接口地址需要以 http:// 或 https:// 开头', 'error')
      return
    }
    if (!pwd) {
      toast('请输入管理密码', 'error')
      return
    }

    localStorage.setItem(LS.api, base)
    var btn = $('#loginBtn')
    btn.disabled = true
    btn.textContent = '登录中…'

    fetch(base, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'admin.login', payload: { password: pwd } })
    })
      .then(function (r) {
        return r.text()
      })
      .then(function (text) {
        var json
        try {
          json = JSON.parse(text)
        } catch (e) {
          throw new Error('接口地址不对，或还没配置 HTTP 访问服务路由')
        }
        if (!json || !json.ok) throw new Error((json && json.message) || '登录失败')
        localStorage.setItem(LS.token, json.data.token)
        localStorage.setItem(LS.name, json.data.shopName || '')
        $('#password').value = ''
        boot()
      })
      .catch(function (e) {
        toast(e.message || '登录失败', 'error')
      })
      .then(function () {
        btn.disabled = false
        btn.textContent = '登 录'
      })
  }

  function logout() {
    localStorage.removeItem(LS.token)
    $('#app').classList.add('hidden')
    $('#login').classList.remove('hidden')
    $('#apiBase').value = localStorage.getItem(LS.api) || DEFAULT_API
  }

  function boot() {
    $('#login').classList.add('hidden')
    $('#app').classList.remove('hidden')
    $('#brandName').textContent = '客厅'
    go('sessions')
  }

  /* ==================== 导航 ==================== */
  function go(view) {
    state.view = view
    var items = document.querySelectorAll('.nav-item')
    for (var i = 0; i < items.length; i++) {
      items[i].classList.toggle('active', items[i].getAttribute('data-view') === view)
    }
    if (!$('#view').innerHTML) $('#view').innerHTML = '<div class="loading">加载中…</div>'

    var load
    if (view === 'sessions') load = loadSessions()
    else if (view === 'bookings') load = loadBookings()
    else if (view === 'menu') load = loadMenu()
    else load = loadSettings()

    return load
      .then(function () {
        render()
        // 打开预约页即视为已读（即使本地状态还是旧的，也清一次）
        if (view === 'bookings') markRead()
      })
      .catch(function (e) {
        $('#view').innerHTML = '<div class="err-box">' + esc(e.message) + '</div>'
      })
  }

  function loadSessions() {
    return Promise.all([api('admin.sessions.list'), api('admin.shop.get')]).then(function (r) {
      state.sessions = r[0]
      state.settings = r[1].settings
      state.unread = Number(state.settings && state.settings.unreadCount) || 0
      if (state.unread === 0) clearBrowserBadge()
    })
  }

  function loadBookings() {
    return api('admin.sessions.list').then(function (r) {
      state.sessions = r
    })
  }

  var DEFAULT_ABV_COLORS = {
    zero: '#9db59a',
    low: '#d9b779',
    medium: '#d08d5c',
    high: '#c96d73',
    lowMax: 12,
    mediumMax: 25
  }

  function abvLevelOf(v) {
    var n = parseFloat(String(v || '').replace(/[^\d.]/g, ''))
    if (!isFinite(n) || n <= 0) return 0
    return Math.max(1, Math.min(5, Math.ceil(n / 8)))
  }

  function abvColorOf(v, cfg) {
    var n = parseFloat(String(v || '').replace(/[^\d.]/g, ''))
    if (!isFinite(n)) return ''
    var c = Object.assign({}, DEFAULT_ABV_COLORS, cfg || {})
    if (n <= 0) return c.zero
    if (n <= c.lowMax) return c.low
    if (n <= c.mediumMax) return c.medium
    return c.high
  }

  function abvPreviewHtml(abvStr, color, lvOverride) {
    var lv = lvOverride != null ? lvOverride : abvLevelOf(abvStr)
    var dots = ''
    for (var i = 0; i < 5; i++) {
      dots += '<span class="abv-dot' + (lv > i ? ' on' : '') + '"></span>'
    }
    return (
      '<span class="abv-preview" style="color:' + esc(color || '#d9b779') + '">' +
      '<span class="abv-dots">' + dots + '</span>' +
      '<span>' + esc(abvStr) + '</span></span>'
    )
  }

  function loadMenu() {
    return api('admin.menu.list').then(function (r) {
      state.menu = {
        categories: r.categories || [],
        items: r.items || [],
        abvColors: Object.assign({}, DEFAULT_ABV_COLORS, r.abvColors || {})
      }
    })
  }

  function loadSettings() {
    return Promise.all([
      api('admin.shop.get'),
      api('admin.push.config').catch(function () { return null })
    ]).then(function (rs) {
      state.settings = rs[0].settings
      state.unread = Number(state.settings && state.settings.unreadCount) || 0
      state.pushPublicKey = (rs[1] && rs[1].publicKey) || ''
    })
  }

  function updateNavBadge() {
    var el = document.getElementById('navBadge')
    if (!el) return
    var n = Number(state.unread) > 0 ? Number(state.unread) : 0
    if (n > 0) {
      el.textContent = n > 99 ? '99+' : String(n)
      el.classList.remove('hidden')
    } else {
      el.textContent = ''
      el.classList.add('hidden')
    }
  }

  function clearBrowserBadge() {
    try {
      if (typeof navigator.clearAppBadge === 'function') navigator.clearAppBadge()
    } catch (e) {}
  }

  /** 清掉未读标记（不影响任何预约数据） */
  function markRead(showToast) {
    return api('admin.push.read', {})
      .then(function () {
        state.unread = 0
        if (state.settings) state.settings.unreadCount = 0
        updateNavBadge()
        clearBrowserBadge()
        if (showToast) toast('已全部标为已读')
      })
      .catch(function (err) {
        if (showToast) toast((err && err.message) || '操作失败', 'error')
      })
  }

  /* ---------- 浏览器 / iPhone 系统通知 ---------- */
  function urlBase64ToUint8Array(base64String) {
    var padding = '='.repeat((4 - (base64String.length % 4)) % 4)
    var base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
    var raw = window.atob(base64)
    var out = new Uint8Array(raw.length)
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
    return out
  }

  function pushSupported() {
    return window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  }

  function refreshPushStatus() {
    var el = document.getElementById('push-status')
    if (!el) return
    if (!pushSupported()) {
      el.textContent = '当前浏览器/系统版本不支持系统通知（iPhone 需要 iOS 16.4 以上，并从主屏幕图标打开后台）'
      return
    }
    if (Notification.permission === 'denied') {
      el.textContent = '通知权限被拒绝：到 iPhone「设置 → 通知 → 客厅后台」中打开，然后再回来点开启'
      return
    }
    if (Notification.permission === 'default') {
      el.textContent = '未开启：点「开启预约通知」，在系统弹窗里选择「允许」'
      return
    }
    navigator.serviceWorker.ready
      .then(function (reg) { return reg.pushManager.getSubscription() })
      .then(function (sub) {
        var current = document.getElementById('push-status')
        if (!current) return
        current.textContent = sub ? '已开启：新预约会以 iPhone 系统通知提醒你' : '已允许通知，但还没订阅：再点一次「开启预约通知」'
      })
      .catch(function (e) {
        el.textContent = '检测失败，请刷新页面再试'
        console.error('[push] 状态检测失败', e)
      })
  }

  function enablePush() {
    if (!pushSupported()) {
      toast('当前设备/系统版本不支持系统通知（iPhone 需 iOS 16.4 以上，并从主屏幕图标打开）', 'error')
      return
    }
    if (!state.pushPublicKey) {
      toast('推送配置还没加载，刷新页面再试', 'error')
      return
    }
    // 必须在用户点击手势里立刻申请权限
    Promise.resolve(Notification.requestPermission())
      .then(function (permission) {
        if (permission !== 'granted') {
          toast('通知权限未开启，请在 iPhone 设置 → 通知 → 客厅后台 中允许', 'error')
          return
        }
        return navigator.serviceWorker
          .register('./sw.js')
          .then(function () { return navigator.serviceWorker.ready })
          .then(function (reg) {
            return reg.pushManager.getSubscription().then(function (sub) {
              if (sub) return sub
              return reg.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(state.pushPublicKey)
              })
            })
          })
          .then(function (sub) {
            var json = sub && sub.toJSON ? sub.toJSON() : sub
            return api('admin.push.subscribe', { subscription: json })
          })
          .then(function () {
            toast('已开启预约通知')
            refreshPushStatus()
          })
      })
      .catch(function (err) {
        toast((err && err.message) || '开启失败，请刷新后再试', 'error')
      })
  }

  /* ==================== 渲染 ==================== */
  function render() {
    var html = ''
    if (state.view === 'sessions') html = sessionsHtml()
    else if (state.view === 'bookings') html = bookingsHtml()
    else if (state.view === 'menu') html = menuHtml()
    else html = settingsHtml()

    $('#view').innerHTML = html
    updateNavBadge()
    if (state.view === 'settings') refreshPushStatus()
  }

  /* ---------- 开放时间：本周 + 下周 + 每周循环模板 ---------- */
  var WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]

  function templateSummary(ws) {
    if (!ws || !ws.enabled) return '未开启 · 每周结束后需手动开灯或点「复制本周到下周」'
    var days = ws.days || []
    var opened = WEEK_ORDER.filter(function (i) {
      return days[i] && days[i].enabled
    })
    if (!opened.length) return '已开启，但周一到周日都设为休息'
    var same = opened.every(function (i) {
      return days[i].open === days[opened[0]].open && days[i].close === days[opened[0]].close
    })
    if (same) {
      var names = opened.map(function (i) { return WEEK[i] }).join('、')
      var closed = WEEK_ORDER.filter(function (i) { return !(days[i] && days[i].enabled) })
      var rest = closed.length ? ' · ' + closed.map(function (i) { return WEEK[i] }).join('、') + '休息' : ''
      return names + ' ' + rangeText(days[opened[0]].open, days[opened[0]].close) + rest
    }
    return opened
      .map(function (i) {
        return WEEK[i] + ' ' + rangeText(days[i].open, days[i].close)
      })
      .join(' / ')
  }

  function dayRow(d) {
    var s = d.session
    var r = d.reservation
    var tpl = d.templateSession
    var open = s ? s.open : tpl ? tpl.open : '19:00'
    var close = s ? s.close : tpl ? tpl.close : '02:00'
    var md = Number(d.date.slice(5, 7)) + '/' + Number(d.date.slice(8))
    var wsOn = !!(state.sessions && state.sessions.weeklySchedule && state.sessions.weeklySchedule.enabled)
    var canReset = !d.past && !r && wsOn && (d.overrideClosed || (s && !s.fromTemplate && tpl))
    var status
    if (r) {
      status =
        '<div class="bk"><span class="bk-dot"></span><b>' + esc(r.name) + '</b> · ' + r.partySize + ' 位' +
        (r.source === 'admin' ? ' <span class="dim small">（代约）</span>' : '') + '</div>' +
        (r.note ? '<div class="small muted bk-note">「' + esc(r.note) + '」</div>' : '')
    } else if (s) {
      status =
        '<div class="free"><span class="free-dot"></span>开灯中，等人预约' +
        (s.fromTemplate ? ' <span class="tpl-tag">按周循环</span>' : wsOn ? ' <span class="tpl-tag">单日调整</span>' : '') +
        '</div>'
    } else {
      status =
        '<div class="dim small">不开灯' +
        (d.overrideClosed ? ' <span class="tpl-tag muted-tag">单日关灯</span>' : '') +
        '</div>'
    }

    var ops = ''
    if (!d.past) {
      ops =
        '<div class="dr-times">' +
        '<input type="time" id="o-' + d.date + '" value="' + esc(open) + '" />' +
        '<span class="dim">—</span>' +
        '<input type="time" id="c-' + d.date + '" value="' + esc(close) + '" />' +
        '</div>' +
        '<div class="dr-btns">' +
        '<button class="btn sm ' + (s ? 'ghost' : 'primary') + '" data-action="ses-save" data-date="' + d.date + '">' + (s ? '改时间' : '开灯') + '</button>' +
        (s && !r ? '<button class="btn sm ghost" data-action="ses-remove" data-date="' + d.date + '">关灯</button>' : '') +
        (canReset ? '<button class="btn sm ghost" data-action="ses-reset" data-date="' + d.date + '">恢复循环</button>' : '') +
        (s && !r ? '<button class="btn sm ghost" data-action="bk-new" data-date="' + d.date + '">代客预约</button>' : '') +
        (r ? '<button class="btn sm danger" data-action="bk-cancel" data-id="' + r._id + '">取消预约</button>' : '') +
        '</div>'
    } else if (s) {
      ops =
        '<span class="dim small">' + esc(s.open) + ' — ' + esc(s.close) + '</span>' +
        (r ? ' <button class="btn sm danger" data-action="bk-cancel" data-id="' + r._id + '">取消预约</button>' : '')
    }

    return (
      '<div class="day-row' + (d.past ? ' past' : '') + (d.isToday ? ' today' : '') + (r ? ' booked' : s ? ' opened' : '') + '">' +
      '<div class="dr-date"><div class="dr-md">' + md + '</div><div class="dr-wk">' + d.weekday + (d.isToday ? ' · 今天' : '') + '</div></div>' +
      '<div class="dr-status">' + status + '</div>' +
      '<div class="dr-ops">' + ops + '</div>' +
      '</div>'
    )
  }

  function sessionsHtml() {
    var data = state.sessions || { days: [] }
    var days = data.days || []
    var s = state.settings || {}
    var ws = data.weeklySchedule || s.weeklySchedule || { enabled: false, days: [] }
    var overnight = data.overnight && days.length && data.overnight.date < days[0].date ? data.overnight : null
    var closed = s.openStatus === 'closed'
    var booked = days.filter(function (d) {
      return d.reservation && !d.past
    }).length
    var opened = days.filter(function (d) {
      return d.session && !d.past
    }).length

    return (
      '<div class="page-head">' +
      '<div><h2>开灯时间</h2><div class="desc">每天安排一段开灯时间，一位客人预约后当天即被预留</div></div>' +
      '<div class="status-actions">' +
      '<button class="btn ghost" data-action="refresh">刷新</button>' +
      '<button class="btn gold" data-action="ses-copy">复制本周到下周</button>' +
      '</div></div>' +

      '<div class="card status-bar">' +
      '<div>' +
      '<div class="status-label">今天</div>' +
      '<div class="status-pill ' + (closed ? 's-closed' : 's-open') + '"><span class="dot"></span>' + (closed ? '临时关灯' : '正常') + '</div>' +
      '<div class="small dim" style="margin-top:6px">临时关灯：小程序首页显示「今天关灯」，今天不再接受预约（已有预约不受影响）</div>' +
      '</div>' +
      '<div class="status-actions">' +
      (closed
        ? '<button class="btn primary" data-action="set-status" data-status="open">恢复</button>'
        : '<button class="btn ghost" data-action="set-status" data-status="closed">今天临时关灯</button>') +
      '</div></div>' +

      '<div class="card status-bar">' +
      '<div>' +
      '<div class="status-label">每周自动循环轮替</div>' +
      '<div class="status-pill ' + (ws.enabled ? 's-open' : 's-closed') + '"><span class="dot"></span>' + (ws.enabled ? '自动循环中' : '未开启') + '</div>' +
      '<div class="small muted" style="margin-top:6px">' + esc(templateSummary(ws)) + '</div>' +
      '<div class="small dim" style="margin-top:4px">每周结束后，新滚出的下周自动按此模板开灯；下方单日改时间或关灯只影响那一天</div>' +
      '</div>' +
      '<div class="status-actions">' +
      '<button class="btn primary" data-action="tpl-edit">设置循环模板</button>' +
      '</div></div>' +

      '<div class="stat-grid" style="grid-template-columns:repeat(2,1fr)">' +
      '<div class="stat"><div class="k">两周内开灯</div><div class="v">' + opened + '</div><div class="s">天</div></div>' +
      '<div class="stat"><div class="k">已被预约</div><div class="v gold">' + booked + '</div><div class="s">天</div></div>' +
      '</div>' +

      (overnight
        ? '<div class="card"><div class="card-head"><h3>昨晚跨夜场次（进行中）</h3><span class="small dim">过零点仍计入昨日场次</span></div>' +
          dayRow(overnight) +
          '</div>'
        : '') +

      '<div class="card"><div class="card-head"><h3>本周</h3></div>' + days.slice(0, 7).map(dayRow).join('') + '</div>' +
      '<div class="card"><div class="card-head"><h3>下周</h3></div>' + days.slice(7, 14).map(dayRow).join('') + '</div>'
    )
  }

  function rangeText(open, close) {
    if (!open || !close) return ''
    return open + ' — ' + (close <= open ? '次日 ' : '') + close
  }

  function bookingsHtml() {
    var data = state.sessions || { days: [] }
    var days = data.days || []
    var overnight = data.overnight && days.length && data.overnight.date < days[0].date ? data.overnight : null
    var upcoming = days.filter(function (d) {
      return d.reservation && !d.past
    })
    var guests = upcoming.reduce(function (s, d) {
      return s + (d.reservation.partySize || 0)
    }, 0)
    var free = days.filter(function (d) {
      return d.session && !d.reservation && !d.past
    }).length
    var next = upcoming[0]

    function dayLine(d) {
      var r = d.reservation
      var s = d.session || {}
      var md = Number(d.date.slice(5, 7)) + '/' + Number(d.date.slice(8))
      var cls = 'day-row'
      var status
      var ops = ''

      if (r) {
        cls += ' booked'
        status =
          '<div class="bk"><span class="bk-dot"></span><b>' + esc(r.name) + '</b> · ' + r.partySize + ' 位' +
          (r.source === 'admin' ? ' <span class="dim small">（代约）</span>' : ' <span class="dim small">（小程序）</span>') +
          '</div>' +
          (r.note ? '<div class="small muted bk-note">「' + esc(r.note) + '」</div>' : '') +
          '<div class="small dim">' + esc(rangeText(s.open, s.close)) + '</div>'
        if (!d.past) {
          ops = '<button class="btn sm danger" data-action="bk-cancel" data-id="' + r._id + '">取消预约</button>'
        } else {
          ops = '<span class="dim small">已结束</span>'
        }
      } else if (d.session) {
        cls += ' opened'
        status = '<div class="free"><span class="free-dot"></span>还空着</div>' +
          '<div class="small dim">' + esc(rangeText(s.open, s.close)) + '</div>'
        if (!d.past) {
          ops = '<button class="btn sm ghost" data-action="bk-new" data-date="' + d.date + '">代客预约</button>'
        }
      } else {
        status = '<div class="dim small">不开灯</div>'
      }

      if (d.past) cls += ' past'
      if (d.isToday) cls += ' today'

      return (
        '<div class="' + cls + '">' +
        '<div class="dr-date"><div class="dr-md">' + md + '</div><div class="dr-wk">' +
        esc(d.weekday) + (d.isToday ? ' · 今天' : '') + '</div></div>' +
        '<div class="dr-status">' + status + '</div>' +
        '<div class="dr-ops">' + ops + '</div>' +
        '</div>'
      )
    }

    function weekBlock(title, list) {
      return (
        '<div class="card"><div class="card-head"><h3>' + title + '</h3>' +
        '<span class="small dim">' + list.filter(function (d) { return d.reservation }).length + ' 场</span></div>' +
        list.map(dayLine).join('') +
        '</div>'
      )
    }

    return (
      '<div class="page-head">' +
      '<div><h2>预约</h2><div class="desc">按天看：谁约了、哪天还空着</div></div>' +
      '<div class="status-actions">' +
      '<button class="btn ghost" data-action="refresh">刷新</button>' +
      '<button class="btn ghost" data-action="mark-read">全部标为已读</button>' +
      '<button class="btn gold" data-action="goto" data-view="sessions">去开灯时间</button>' +
      '</div></div>' +

      '<div class="stat-grid" style="grid-template-columns:repeat(3,1fr)">' +
      '<div class="stat"><div class="k">待到店</div><div class="v gold">' + upcoming.length + '</div><div class="s">场</div></div>' +
      '<div class="stat"><div class="k">客人</div><div class="v">' + guests + '</div><div class="s">位</div></div>' +
      '<div class="stat"><div class="k">还空着</div><div class="v">' + free + '</div><div class="s">天</div></div>' +
      '</div>' +

      (next
        ? '<div class="card"><div class="small dim">下一场</div><div style="font-size:20px;margin-top:6px">' +
          Number(next.date.slice(5, 7)) + '/' + Number(next.date.slice(8)) + ' ' + esc(next.weekday) +
          ' · ' + esc(next.reservation.name) + ' · ' + next.reservation.partySize + ' 位 · ' + esc(next.session.open) +
          '</div></div>'
        : '') +

      (overnight
        ? '<div class="card"><div class="card-head"><h3>昨晚跨夜场次（进行中）</h3><span class="small dim">过零点仍计入昨日场次</span></div>' +
          dayLine(Object.assign({}, overnight, { past: false })) +
          '</div>'
        : '') +

      weekBlock('本周', days.slice(0, 7)) +
      weekBlock('下周', days.slice(7, 14))
    )
  }

  function menuHtml() {
    var cats = state.menu.categories
    var items = state.menu.items
    var abvCfg = Object.assign({}, DEFAULT_ABV_COLORS, state.menu.abvColors || {})
    var catName = {}
    cats.forEach(function (c) {
      catName[c._id] = c.name
    })

    var chips =
      '<div class="chip ' + (state.menuCat === 'all' ? 'active' : '') + '" data-action="menu-cat" data-cat="all">全部 (' + items.length + ')</div>' +
      cats
        .map(function (c) {
          var count = items.filter(function (i) {
            return i.categoryId === c._id
          }).length
          return (
            '<div class="chip ' + (state.menuCat === c._id ? 'active' : '') + '" data-action="menu-cat" data-cat="' + c._id + '">' +
            esc(c.name) + ' (' + count + ')' +
            '<span class="x" data-action="cat-edit" data-id="' + c._id + '" title="编辑">✎</span>' +
            '<span class="x" data-action="cat-del" data-id="' + c._id + '" title="删除">✕</span>' +
            '</div>'
          )
        })
        .join('') +
      '<div class="chip" data-action="cat-add">＋ 分类</div>'

    var list = items.filter(function (i) {
      return state.menuCat === 'all' || i.categoryId === state.menuCat
    })

    var rows = list.length
      ? list
          .map(function (i) {
            var soldOut = i.soldOut
            var off = i.enabled === false
            var abvCell = i.abv
              ? abvPreviewHtml(i.abv, abvColorOf(i.abv, abvCfg))
              : '<span class="dim">—</span>'
            return (
              '<tr>' +
              '<td class="td-item"><div class="item-cell">' +
              (i.image ? '<img class="item-thumb" src="' + esc(i.imageUrl || i.image) + '" alt="" />' : '<span class="item-thumb none"></span>') +
              '<div class="item-info"><b>' + esc(i.name) + '</b>' +
              (i.description ? '<div class="small dim item-desc">' + esc(i.description) + '</div>' : '') +
              '</div></div></td>' +
              '<td class="td-cat">' + esc(catName[i.categoryId] || '未分类') + '</td>' +
              '<td class="td-abv">' + abvCell + '</td>' +
              '<td class="td-status">' +
              (soldOut ? '<span class="pill p-cancelled">售罄</span> ' : '') +
              (off ? '<span class="pill p-done">已下架</span>' : '') +
              (!soldOut && !off ? '<span class="pill p-confirmed">在售</span>' : '') +
              '</td>' +
              '<td class="td-ops"><div class="t-actions">' +
              '<button class="btn sm ghost" data-action="item-soldout" data-id="' + i._id + '">' + (soldOut ? '补货' : '售罄') + '</button>' +
              '<button class="btn sm ghost" data-action="item-edit" data-id="' + i._id + '">编辑</button>' +
              '<button class="btn sm danger" data-action="item-del" data-id="' + i._id + '">删除</button>' +
              '</div></td>' +
              '</tr>'
            )
          })
          .join('')
      : '<tr class="empty-row"><td colspan="5"><div class="empty">这个分类下还没有酒品</div></td></tr>'

    var abvLegend =
      '<div class="abv-legend" data-action="abv-colors" title="点击修改酒精度分档配色">' +
      '<span class="small dim">酒精度配色：</span>' +
      '<span class="abv-lg"><i style="background:' + esc(abvCfg.zero) + '"></i>无酒精 0%</span>' +
      '<span class="abv-lg"><i style="background:' + esc(abvCfg.low) + '"></i>低度 ≤' + abvCfg.lowMax + '%</span>' +
      '<span class="abv-lg"><i style="background:' + esc(abvCfg.medium) + '"></i>中度 ≤' + abvCfg.mediumMax + '%</span>' +
      '<span class="abv-lg"><i style="background:' + esc(abvCfg.high) + '"></i>高度 >' + abvCfg.mediumMax + '%</span>' +
      '<span class="abv-lg-edit">修改</span>' +
      '</div>'

    return (
      '<div class="page-head">' +
      '<div><h2>酒单管理</h2><div class="desc">售罄的酒品会在小程序里标记为「售罄」</div></div>' +
      '<div class="status-actions">' +
      '<button class="btn ghost" data-action="abv-colors">酒精度配色</button>' +
      '<button class="btn primary" data-action="item-add">＋ 新增酒品</button>' +
      '</div></div>' +
      abvLegend +
      '<div class="chips">' + chips + '</div>' +
      '<div class="card menu-card"><div class="table-wrap"><table class="menu-table"><thead><tr>' +
      '<th>名称</th><th>分类</th><th>酒精度</th><th>状态</th><th>操作</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table></div></div>'
    )
  }

  function settingsHtml() {
    var s = state.settings || {}
    var res = s.reservation || {}
    return (
      '<div class="page-head"><div><h2>设置</h2><div class="desc">修改后小程序端立即生效</div></div>' +
      '<button class="btn primary" data-action="settings-save">保存设置</button></div>' +

      '<div class="card">' +
      '<div class="card-head"><h3>首页</h3></div>' +
      '<div class="form-grid">' +
      '<div class="full"><label>一句话（首页引号里那句）</label><textarea id="s-notice">' + esc(s.notice) + '</textarea></div>' +
      '<div class="full"><label>临时关灯时的留言（选填）</label><input id="s-status-note" value="' + esc(s.statusNote) + '" placeholder="如：今天出门进货，周五见" /></div>' +
      '<div><label>联系电话（选填，显示在页脚）</label><input id="s-phone" value="' + esc(s.phone) + '" /></div>' +
      '<div><label>地址（选填）</label><input id="s-address" value="' + esc(s.address) + '" /></div>' +
      '<div><label>纬度（选填，用于导航）</label><input id="s-lat" value="' + esc(s.latitude) + '" /></div>' +
      '<div><label>经度（选填）</label><input id="s-lng" value="' + esc(s.longitude) + '" /></div>' +
      '</div></div>' +

      '<div class="card">' +
      '<div class="card-head"><h3>预约规则</h3></div>' +
      '<div class="form-grid">' +
      '<div><label>一次最多几位</label><input id="r-max" type="number" min="1" max="30" value="' + esc(res.maxPartySize) + '" /></div>' +
      '<div><label>每位客人最多同时持有几个预约</label><input id="r-active" type="number" min="1" max="10" value="' + esc(res.maxActivePerUser) + '" /></div>' +
      '</div>' +
      '<div class="small dim" style="margin-top:10px">距结束不到 1 小时的场次不再接受预约；客人在开始前都可以自己取消。</div>' +
      '</div>' +

      '<div class="card">' +
      '<div class="card-head"><h3>预约通知</h3><button class="btn sm ghost" data-action="notify-test">发送测试</button></div>' +
      '<div class="form-grid">' +
      '<div class="full"><label>Webhook 地址</label><input id="s-notify-webhook" value="' + esc(s.notifyWebhook || '') + '" placeholder="企业微信群机器人 / 飞书 / 钉钉 / Server酱 的地址" /></div>' +
      '</div>' +
      '<div class="small dim" style="margin-top:8px">有新预约时自动推送一条消息到这个地址（支持 企业微信群机器人、飞书、钉钉、Server酱）。保存后点「发送测试」验证。</div>' +
      '</div>' +

      '<div class="card">' +
      '<div class="card-head"><h3>本机系统通知</h3>' +
      '<button class="btn sm ghost" data-action="push-mock">模拟新预约</button>' +
      '<button class="btn sm ghost" data-action="push-test">发送测试</button>' +
      '<button class="btn sm primary" data-action="push-enable">开启预约通知</button></div>' +
      '<div id="push-status" class="small dim">检测中…</div>' +
      '<div class="small dim" style="margin-top:8px">新预约时由 iPhone 系统通知提醒你，不经过微信或第三方服务。需要 iOS 16.4 以上，并从主屏幕上的后台图标打开；第一次需要允许通知权限。</div>' +
      '</div>'
    )
  }

  /* ==================== 弹窗 ==================== */
  var modalEl = null

  function closeModal() {
    if (modalEl && modalEl.parentNode) modalEl.parentNode.removeChild(modalEl)
    modalEl = null
  }

  function openModal(title, bodyHtml, onOk, okText, onMount) {
    closeModal()
    var wrap = document.createElement('div')
    wrap.className = 'overlay'
    wrap.innerHTML =
      '<div class="modal">' +
      '<div class="modal-head"><h3>' + esc(title) + '</h3><button class="icon-btn" data-close>✕</button></div>' +
      '<form class="modal-body">' + bodyHtml + '</form>' +
      '<div class="modal-foot">' +
      '<button class="btn ghost" data-close>取消</button>' +
      '<button class="btn primary" data-ok>' + esc(okText || '保存') + '</button>' +
      '</div></div>'

    document.body.appendChild(wrap)
    modalEl = wrap

    wrap.querySelector('form').addEventListener('submit', function (e) {
      e.preventDefault()
    })
    if (onMount) onMount(wrap)

    var closers = wrap.querySelectorAll('[data-close]')
    for (var i = 0; i < closers.length; i++) {
      closers[i].addEventListener('click', closeModal)
    }
    wrap.addEventListener('click', function (e) {
      if (e.target === wrap) closeModal()
    })

    wrap.querySelector('[data-ok]').addEventListener('click', function () {
      var values = {}
      var fields = wrap.querySelectorAll('[name]')
      for (var j = 0; j < fields.length; j++) {
        var f = fields[j]
        values[f.name] = f.type === 'checkbox' ? f.checked : f.value
      }
      var btn = this
      btn.disabled = true
      Promise.resolve()
        .then(function () {
          return onOk(values)
        })
        .then(function () {
          closeModal()
        })
        .catch(function (e) {
          toast(e.message || '操作失败', 'error')
        })
        .then(function () {
          btn.disabled = false
        })
    })
  }

  /* ==================== 各弹窗表单 ==================== */
  function bookingModal(date) {
    var max = (state.settings && state.settings.reservation && state.settings.reservation.maxPartySize) || 8
    openModal(
      '代客预约 · ' + date + ' ' + weekdayOf(date),
      '<div class="field"><label>称呼</label><input name="name" maxlength="12" placeholder="电话或当面约的客人" /></div>' +
        '<div class="field"><label>几位（最多 ' + max + '）</label><input name="partySize" type="number" min="1" max="' + max + '" value="2" /></div>' +
        '<div class="field"><label>备注</label><input name="note" maxlength="100" /></div>',
      function (v) {
        return api('admin.booking.create', { date: date, name: v.name, partySize: Number(v.partySize), note: v.note }).then(function () {
          toast('已代客预约')
          go('sessions')
        })
      },
      '预约'
    )
  }

  function templateModal() {
    var ws = (state.sessions && state.sessions.weeklySchedule) ||
      (state.settings && state.settings.weeklySchedule) || { enabled: false, days: [] }
    var days = ws.days || []

    var rowsHtml = WEEK_ORDER.map(function (idx) {
      var d = days[idx] || { enabled: false, open: '19:00', close: '02:00' }
      return (
        '<div class="tpl-row">' +
        '<label class="tpl-day"><input type="checkbox" name="d' + idx + '_on" ' + (d.enabled ? 'checked' : '') + ' />' +
        '<span>' + WEEK[idx] + '</span></label>' +
        '<div class="tpl-times">' +
        '<input type="time" name="d' + idx + '_open" value="' + esc(d.open || '19:00') + '" />' +
        '<span class="dim">—</span>' +
        '<input type="time" name="d' + idx + '_close" value="' + esc(d.close || '02:00') + '" />' +
        '</div></div>'
      )
    }).join('')

    openModal(
      '每周自动循环模板',
      '<div class="tpl-top">' +
        '<label class="tpl-switch"><input type="checkbox" name="enabled" ' + (ws.enabled ? 'checked' : '') + ' /> 开启自动按周循环轮替</label>' +
        '<button type="button" class="btn sm ghost" data-tpl-from-week>按本周填入</button>' +
        '</div>' +
        '<div class="small dim" style="margin-bottom:12px">每周结束后，新滚出的下周自动按以下时间开灯；跨夜场次（如 19:00 — 02:00）过零点仍算昨日场次。</div>' +
        '<div class="tpl-list">' + rowsHtml + '</div>' +
        '<label class="tpl-apply"><input type="checkbox" name="applyToOpen" /> 同时应用到这两周未预约的日子（清除此前的单日手动覆盖，已有预约不受影响）</label>',
      function (v) {
        var outDays = []
        for (var i = 0; i < 7; i++) {
          outDays.push({
            enabled: !!v['d' + i + '_on'],
            open: v['d' + i + '_open'] || '19:00',
            close: v['d' + i + '_close'] || '02:00'
          })
        }
        return api('admin.sessions.template.save', {
          enabled: !!v.enabled,
          days: outDays,
          applyToOpen: !!v.applyToOpen
        }).then(function (r) {
          var msg = r.weeklySchedule.enabled ? '循环模板已开启' : '循环模板已停用'
          if (r.applied && r.resetCount) msg += '，已同步更新 ' + r.resetCount + ' 天'
          toast(msg)
          return go('sessions')
        })
      },
      '保存模板',
      function (wrap) {
        var btn = wrap.querySelector('[data-tpl-from-week]')
        if (!btn) return
        btn.addEventListener('click', function () {
          var thisWeek = ((state.sessions && state.sessions.days) || []).slice(0, 7)
          if (thisWeek.length < 7) return
          var enBox = wrap.querySelector('input[name="enabled"]')
          if (enBox) enBox.checked = true
          // thisWeek 顺序是周一(1)..周日(0)
          WEEK_ORDER.forEach(function (idx, pos) {
            var day = thisWeek[pos]
            var on = wrap.querySelector('input[name="d' + idx + '_on"]')
            var op = wrap.querySelector('input[name="d' + idx + '_open"]')
            var cl = wrap.querySelector('input[name="d' + idx + '_close"]')
            if (day && day.session) {
              if (on) on.checked = true
              if (op) op.value = day.session.open
              if (cl) cl.value = day.session.close
            } else if (on) {
              on.checked = false
            }
          })
          toast('已按本周开灯时间填入，确认后点保存')
        })
      }
    )
  }

  function abvColorModal() {
    var cfg = Object.assign({}, DEFAULT_ABV_COLORS, (state.menu && state.menu.abvColors) || {})
    var tiers = [
      { key: 'zero', title: '无酒精', rangeHtml: '<span class="dim small">0%</span>', sample: '0%', lv: 0 },
      {
        key: 'low',
        title: '低度',
        rangeHtml: '<span class="dim small">≤</span><input class="abv-num" type="number" name="lowMax" min="1" max="80" value="' + cfg.lowMax + '" /><span class="dim small">%</span>',
        sample: '10%',
        lv: 2
      },
      {
        key: 'medium',
        title: '中度',
        rangeHtml: '<span class="dim small">≤</span><input class="abv-num" type="number" name="mediumMax" min="2" max="95" value="' + cfg.mediumMax + '" /><span class="dim small">%</span>',
        sample: '24%',
        lv: 3
      },
      { key: 'high', title: '高度', rangeHtml: '<span class="dim small" data-high-hint>&gt; ' + cfg.mediumMax + '%</span>', sample: '40%', lv: 5 }
    ]

    var rowsHtml = tiers
      .map(function (t) {
        var col = cfg[t.key]
        return (
          '<div class="abv-cfg-row" data-tier="' + t.key + '">' +
          '<div class="abv-cfg-meta"><b>' + t.title + '</b><div class="abv-cfg-range">' + t.rangeHtml + '</div></div>' +
          '<div class="abv-cfg-pick">' +
          '<input type="color" class="abv-swatch" data-pick="' + t.key + '" value="' + esc(col) + '" />' +
          '<input type="text" class="abv-hex" name="' + t.key + '" value="' + esc(col) + '" maxlength="7" />' +
          '</div>' +
          '<div class="abv-cfg-demo" data-demo="' + t.key + '">' + abvPreviewHtml(t.sample, col, t.lv) + '</div>' +
          '</div>'
        )
      })
      .join('')

    openModal(
      '酒精度分档配色',
      '<div class="tpl-top">' +
        '<div class="small dim">小程序酒单中的等高圆点（● ● ○ ○ ○）与酒精度文字将按以下分档自动变色</div>' +
        '<button type="button" class="btn sm ghost" data-abv-default>恢复默认</button>' +
        '</div>' +
        '<div class="abv-cfg-list">' + rowsHtml + '</div>',
      function (v) {
        var lowMax = Number(v.lowMax)
        var mediumMax = Number(v.mediumMax)
        if (isNaN(lowMax) || isNaN(mediumMax) || mediumMax <= lowMax) {
          return Promise.reject(new Error('中度上限需大于低度上限'))
        }
        return api('admin.shop.update', {
          settings: {
            abvColors: {
              zero: v.zero,
              low: v.low,
              medium: v.medium,
              high: v.high,
              lowMax: lowMax,
              mediumMax: mediumMax
            }
          }
        }).then(function () {
          toast('酒精度配色已保存')
          return go('menu')
        })
      },
      '保存配色',
      function (wrap) {
        function syncTier(key, hex) {
          if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return
          var p = wrap.querySelector('[data-pick="' + key + '"]')
          var t = wrap.querySelector('input[name="' + key + '"]')
          var d = wrap.querySelector('[data-demo="' + key + '"] .abv-preview')
          if (p && p.value.toLowerCase() !== hex.toLowerCase()) p.value = hex
          if (t && t.value.toLowerCase() !== hex.toLowerCase()) t.value = hex.toLowerCase()
          if (d) d.style.color = hex
        }
        ;['zero', 'low', 'medium', 'high'].forEach(function (key) {
          var p = wrap.querySelector('[data-pick="' + key + '"]')
          var t = wrap.querySelector('input[name="' + key + '"]')
          if (p) {
            p.addEventListener('input', function () {
              syncTier(key, p.value)
            })
          }
          if (t) {
            t.addEventListener('input', function () {
              var val = t.value.trim()
              if (val.length === 7) syncTier(key, val)
            })
          }
        })
        var medIn = wrap.querySelector('input[name="mediumMax"]')
        var highHint = wrap.querySelector('[data-high-hint]')
        if (medIn && highHint) {
          medIn.addEventListener('input', function () {
            highHint.textContent = '> ' + (medIn.value || 25) + '%'
          })
        }
        var resetBtn = wrap.querySelector('[data-abv-default]')
        if (resetBtn) {
          resetBtn.addEventListener('click', function () {
            ;['zero', 'low', 'medium', 'high'].forEach(function (k) {
              syncTier(k, DEFAULT_ABV_COLORS[k])
            })
            var lowIn = wrap.querySelector('input[name="lowMax"]')
            if (lowIn) lowIn.value = DEFAULT_ABV_COLORS.lowMax
            if (medIn) medIn.value = DEFAULT_ABV_COLORS.mediumMax
            if (highHint) highHint.textContent = '> ' + DEFAULT_ABV_COLORS.mediumMax + '%'
          })
        }
      }
    )
  }

  function categoryModal(c) {
    openModal(
      c ? '编辑分类' : '新增分类',
      '<div class="field"><label>分类名称</label><input name="name" value="' + esc(c ? c.name : '') + '" placeholder="如 经典鸡尾酒" /></div>' +
        '<div class="field"><label>排序（数字小的靠前）</label><input name="sort" type="number" value="' + (c && c.sort ? c.sort : 0) + '" /></div>' +
        '<div class="field"><label><input type="checkbox" name="enabled" ' + (!c || c.enabled !== false ? 'checked' : '') + '/> 在小程序显示</label></div>',
      function (v) {
        var payload = { name: v.name, sort: Number(v.sort), enabled: v.enabled }
        if (c) {
          payload.id = c._id
          return api('admin.menu.category.update', payload).then(function () {
            toast('已保存')
            return go('menu')
          })
        }
        return api('admin.menu.category.create', payload).then(function () {
          toast('已添加')
          return go('menu')
        })
      }
    )
  }

  function itemModal(item, defaultCat) {
    var cats = state.menu.categories
    if (!cats.length) {
      toast('请先创建酒单分类', 'error')
      return
    }
    var catOptions = cats
      .map(function (c) {
        var sel = item ? item.categoryId === c._id : defaultCat === c._id
        return '<option value="' + c._id + '"' + (sel ? ' selected' : '') + '>' + esc(c.name) + '</option>'
      })
      .join('')

    openModal(
      item ? '编辑酒品' : '新增酒品',
      '<div class="field"><label>名称</label><input name="name" value="' + esc(item ? item.name : '') + '" placeholder="如 威士忌酸" /></div>' +
        '<div class="field"><label>分类</label><select name="categoryId">' + catOptions + '</select></div>' +
        '<div class="field"><label>单位</label><input name="unit" value="' + esc(item ? item.unit : '杯') + '" /></div>' +
        '<div class="field"><label>酒精度（选填）</label><input name="abv" value="' + esc(item ? item.abv : '') + '" placeholder="12%" /></div>' +
        '<div class="field"><label>描述（选填）</label><textarea name="description">' + esc(item ? item.description : '') + '</textarea></div>' +
        imageFieldHtml(item) +
        '<div class="field"><label>标签（选填）</label><input name="tags" value="' + esc(item ? item.tags : '') + '" placeholder="招牌 / 新品" /></div>' +
        '<div class="field"><label>排序</label><input name="sort" type="number" value="' + (item && item.sort ? item.sort : 0) + '" /></div>' +
        '<div class="field"><label><input type="checkbox" name="soldOut" ' + (item && item.soldOut ? 'checked' : '') + '/> 标记售罄</label></div>' +
        '<div class="field"><label><input type="checkbox" name="enabled" ' + (!item || item.enabled !== false ? 'checked' : '') + '/> 在小程序显示</label></div>',
      function (v) {
        var payload = {
          name: v.name,
          categoryId: v.categoryId,
          unit: v.unit,
          abv: v.abv,
          description: v.description,
          image: v.image,
          tags: v.tags,
          sort: Number(v.sort),
          soldOut: v.soldOut,
          enabled: v.enabled
        }
        if (imgUploading) return Promise.reject(new Error('图片还在上传，请稍等'))
        if (item) {
          payload.id = item._id
          return api('admin.menu.item.update', payload).then(function () {
            toast('已保存')
            return go('menu')
          })
        }
        return api('admin.menu.item.create', payload).then(function () {
          toast('已添加')
          return go('menu')
        })
      },
      '保存',
      bindImageField
    )
  }

  /* ==================== 酒品配图 ==================== */
  var imgUploading = false

  function imageFieldHtml(item) {
    var ref = (item && item.image) || ''
    var url = (item && (item.imageUrl || item.image)) || ''
    return (
      '<div class="field"><label>配图（选填）</label>' +
      '<div class="img-pick' + (ref ? ' has-img' : '') + '" data-img-pick>' +
      '<div class="img-box" data-img-choose title="点击上传">' +
      '<img data-img-preview src="' + esc(url) + '" alt="" />' +
      '<span class="img-empty">＋<br />上传图片</span>' +
      '<span class="img-busy">上传中…</span>' +
      '</div>' +
      '<div class="img-side">' +
      '<div class="img-btns">' +
      '<button type="button" class="btn sm ghost" data-img-choose>' + (ref ? '更换' : '选择图片') + '</button>' +
      '<button type="button" class="btn sm ghost" data-img-clear>移除</button>' +
      '</div>' +
      '<div class="small dim">JPG / PNG，自动压缩到约 80KB。方图或竖图最好看；标了「招牌」且有图的酒会在小程序里做成大图卡片。</div>' +
      '<input data-img-url placeholder="或粘贴 https:// 图片地址" value="' + esc(/^https:/i.test(ref) ? ref : '') + '" />' +
      '</div>' +
      '<input type="file" accept="image/jpeg,image/png,image/webp" data-img-file hidden />' +
      '<input type="hidden" name="image" value="' + esc(ref) + '" />' +
      '</div></div>'
    )
  }

  function bindImageField(wrap) {
    var box = wrap.querySelector('[data-img-pick]')
    if (!box) return
    imgUploading = false
    var file = box.querySelector('[data-img-file]')
    var hidden = box.querySelector('input[name="image"]')
    var preview = box.querySelector('[data-img-preview]')
    var urlInput = box.querySelector('[data-img-url]')
    var chooseBtn = box.querySelector('button[data-img-choose]')

    function show(ref, url) {
      hidden.value = ref
      preview.src = url || ''
      box.classList.toggle('has-img', !!ref)
      chooseBtn.textContent = ref ? '更换' : '选择图片'
    }

    var choosers = box.querySelectorAll('[data-img-choose]')
    for (var i = 0; i < choosers.length; i++) {
      choosers[i].addEventListener('click', function () {
        if (!imgUploading) file.click()
      })
    }
    box.querySelector('[data-img-clear]').addEventListener('click', function () {
      urlInput.value = ''
      show('', '')
    })
    urlInput.addEventListener('change', function () {
      var v = urlInput.value.trim()
      if (!v) return show('', '')
      if (!/^https:\/\//i.test(v)) return toast('图片地址需以 https:// 开头', 'error')
      show(v, v)
    })
    file.addEventListener('change', function () {
      var f = file.files && file.files[0]
      file.value = ''
      if (!f) return
      imgUploading = true
      box.classList.add('busy')
      compressImage(f)
        .then(function (dataUrl) {
          return api('admin.menu.image.upload', { data: dataUrl })
        })
        .then(function (r) {
          urlInput.value = ''
          show(r.fileID, r.url)
          toast('图片已上传，记得点保存')
        })
        .catch(function (e) {
          toast(e.message || '上传失败', 'error')
        })
        .then(function () {
          imgUploading = false
          box.classList.remove('busy')
        })
    })
  }

  /**
   * 浏览器里先压缩再上传。
   * HTTP 访问服务的请求体上限约 100KB，所以这里的目标是 dataURL ≤ 78KB，
   * 先降质量，再降尺寸，直到塞得下为止。
   */
  var UPLOAD_TARGET = 78 * 1024

  function compressImage(f) {
    return new Promise(function (resolve, reject) {
      if (!/^image\//.test(f.type)) return reject(new Error('请选择图片文件'))
      var reader = new FileReader()
      reader.onerror = function () {
        reject(new Error('读取图片失败'))
      }
      reader.onload = function () {
        var img = new Image()
        img.onerror = function () {
          reject(new Error('这张图片打不开，换一张试试'))
        }
        img.onload = function () {
          function encode(maxSide, q) {
            var scale = Math.min(1, maxSide / Math.max(img.width, img.height))
            var w = Math.max(1, Math.round(img.width * scale))
            var h = Math.max(1, Math.round(img.height * scale))
            var canvas = document.createElement('canvas')
            canvas.width = w
            canvas.height = h
            var ctx = canvas.getContext('2d')
            ctx.fillStyle = '#141110' // 透明 PNG 铺上小程序底色
            ctx.fillRect(0, 0, w, h)
            ctx.drawImage(img, 0, 0, w, h)
            return canvas.toDataURL('image/jpeg', q)
          }

          var maxSide = 1000
          var q = 0.8
          var out = encode(maxSide, q)
          var guard = 0
          while (out.length > UPLOAD_TARGET && guard < 12) {
            guard++
            if (q > 0.45) {
              q = Math.max(0.4, q - 0.1)
            } else {
              maxSide = Math.round(maxSide * 0.8)
              q = 0.7
            }
            if (maxSide < 320) break
            out = encode(maxSide, q)
          }
          if (out.length > UPLOAD_TARGET) {
            return reject(new Error('这张图太大，压缩后仍超出限制，换一张试试'))
          }
          resolve(out)
        }
        img.src = reader.result
      }
      reader.readAsDataURL(f)
    })
  }

  function onViewClick(e) {
    var target = e.target.closest('[data-action]')
    if (!target) return
    var action = target.getAttribute('data-action')
    var id = target.getAttribute('data-id')

    if (action === 'refresh') {
      go(state.view)
    } else if (action === 'goto') {
      go(target.getAttribute('data-view'))
    } else if (action === 'set-status') {
      var status = target.getAttribute('data-status')
      if (status === 'closed' && !confirm('今天临时关灯？小程序首页会显示「今天关灯」，今天不再接受新预约。')) return
      api('admin.shop.status', { status: status })
        .then(function () {
          toast(status === 'open' ? '已恢复' : '今天已关灯')
          return go(state.view)
        })
        .catch(function (err) {
          toast(err.message, 'error')
        })
    } else if (action === 'ses-save') {
      var date = target.getAttribute('data-date')
      var o = $('#o-' + date).value
      var c = $('#c-' + date).value
      if (!o || !c) return toast('请填写开始和结束时间', 'error')
      target.disabled = true
      api('admin.sessions.set', { date: date, open: o, close: c })
        .then(function () {
          toast(date.slice(5) + ' 已开灯 ' + o + ' — ' + c)
          return go('sessions')
        })
        .catch(function (err) {
          target.disabled = false
          toast(err.message, 'error')
        })
    } else if (action === 'ses-remove') {
      var d2 = target.getAttribute('data-date')
      api('admin.sessions.remove', { date: d2 })
        .then(function () {
          toast(d2.slice(5) + ' 已关灯')
          return go('sessions')
        })
        .catch(function (err) {
          toast(err.message, 'error')
        })
    } else if (action === 'ses-reset') {
      var d3 = target.getAttribute('data-date')
      api('admin.sessions.reset', { date: d3 })
        .then(function () {
          toast(d3.slice(5) + ' 已恢复按周循环')
          return go('sessions')
        })
        .catch(function (err) {
          toast(err.message, 'error')
        })
    } else if (action === 'tpl-edit') {
      templateModal()
    } else if (action === 'ses-copy') {
      if (!confirm('把本周每天的开灯时间复制到下周？下周已有预约的日子保持不变，本周不开灯的日子下周也会关灯。')) return
      api('admin.sessions.copyWeek')
        .then(function (r) {
          toast('已复制 ' + r.copied + ' 天' + (r.skipped ? '，' + r.skipped + ' 天因已有预约跳过' : ''))
          return go('sessions')
        })
        .catch(function (err) {
          toast(err.message, 'error')
        })
    } else if (action === 'bk-new') {
      bookingModal(target.getAttribute('data-date'))
    } else if (action === 'bk-cancel') {
      if (!confirm('取消这个预约？当天会重新开灯供其他客人预约。建议先联系客人。')) return
      api('admin.booking.cancel', { id: id })
        .then(function () {
          toast('已取消')
          return go(state.view)
        })
        .catch(function (err) {
          toast(err.message, 'error')
        })
    } else if (action === 'cat-add') {
      categoryModal(null)
    } else if (action === 'cat-edit') {
      e.stopPropagation()
      var cat = state.menu.categories.filter(function (x) {
        return x._id === id
      })[0]
      if (cat) categoryModal(cat)
    } else if (action === 'cat-del') {
      e.stopPropagation()
      if (!confirm('确定删除这个分类？')) return
      api('admin.menu.category.delete', { id: id })
        .then(function () {
          toast('已删除')
          go('menu')
        })
        .catch(function (err) {
          toast(err.message, 'error')
        })
    } else if (action === 'menu-cat') {
      state.menuCat = target.getAttribute('data-cat')
      render()
    } else if (action === 'abv-colors') {
      abvColorModal()
    } else if (action === 'item-add') {
      itemModal(null, state.menuCat !== 'all' ? state.menuCat : null)
    } else if (action === 'item-edit') {
      var item = state.menu.items.filter(function (x) {
        return x._id === id
      })[0]
      if (item) itemModal(item)
    } else if (action === 'item-soldout') {
      var it = state.menu.items.filter(function (x) {
        return x._id === id
      })[0]
      if (!it) return
      var payload = Object.assign({}, it, { id: it._id, soldOut: !it.soldOut })
      api('admin.menu.item.update', payload)
        .then(function () {
          toast(it.soldOut ? '已恢复供应' : '已标记售罄')
          go('menu')
        })
        .catch(function (err) {
          toast(err.message, 'error')
        })
    } else if (action === 'item-del') {
      if (!confirm('确定删除这个酒品？')) return
      api('admin.menu.item.delete', { id: id })
        .then(function () {
          toast('已删除')
          go('menu')
        })
        .catch(function (err) {
          toast(err.message, 'error')
        })
    } else if (action === 'push-mock') {
      api('admin.push.test', { mock: true })
        .then(function () {
          toast('模拟新预约已发送（不会写入预约）')
        })
        .catch(function (err) {
          toast(err.message || '发送失败', 'error')
        })
    } else if (action === 'mark-read') {
      markRead(true)
    } else if (action === 'push-enable') {
      enablePush()
    } else if (action === 'push-test') {
      api('admin.push.test', {})
        .then(function () {
          toast('测试通知已发送，请查看 iPhone 通知')
        })
        .catch(function (err) {
          toast(err.message || '发送失败', 'error')
        })
    } else if (action === 'notify-test') {
      api('admin.notify.test', {})
        .then(function () {
          toast('测试消息已发送，请查看接收端')
        })
        .catch(function (err) {
          toast(err.message || '发送失败', 'error')
        })
    } else if (action === 'settings-save') {
      saveSettings()
    }
  }

  function saveSettings() {
    var payload = {
      phone: $('#s-phone').value,
      address: $('#s-address').value,
      latitude: $('#s-lat').value,
      longitude: $('#s-lng').value,
      notice: $('#s-notice').value,
      statusNote: $('#s-status-note').value,
      notifyWebhook: $('#s-notify-webhook').value,
      reservation: {
        maxPartySize: Number($('#r-max').value),
        maxActivePerUser: Number($('#r-active').value)
      }
    }
    api('admin.shop.update', { settings: payload })
      .then(function () {
        toast('设置已保存')
      })
      .catch(function (err) {
        toast(err.message, 'error')
      })
  }

  /* ==================== 初始化 ==================== */
  function init() {
    $('#apiBase').value = localStorage.getItem(LS.api) || DEFAULT_API
    $('#loginBtn').addEventListener('click', doLogin)
    $('#password').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') doLogin()
    })
    $('#logoutBtn').addEventListener('click', function () {
      logout()
    })
    $('#nav').addEventListener('click', function (e) {
      var item = e.target.closest('.nav-item')
      if (item) go(item.getAttribute('data-view'))
    })
    $('#view').addEventListener('click', onViewClick)

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('./sw.js')
        .then(function (reg) {
          if (reg && reg.update) reg.update().catch(function () {})
        })
        .catch(function (e) {
          console.error('[push] Service Worker 注册失败', e)
        })
    }

    if (localStorage.getItem(LS.api) && localStorage.getItem(LS.token)) {
      boot()
    }
  }

  init()
})()
