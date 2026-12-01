// 设置和科研工坊共用同一套宿主登录流程。发起弹窗负责轮询并在关闭时取消自己发起的授权。
import React, { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Button, Input, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { showToast } from './toast.jsx'

const LOGIN_SITES = {
  cn: { label: '中国', origin: 'https://jadense.cn', available: true },
  international: { label: '国际', origin: 'https://jadense.com', available: false },
}

/** 账号事件由 accountCall 发布；弹窗只管理本次登录，不改变调用处的页面选择。 */
export function AccountLoginDialog({ accountCall, onClose, reauthorizeOrigin }) {
  const [modal, setModal] = useState('choose')
  const [site, setSite] = useState('cn')
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [visible, setVisible] = useState(false)
  const [browser, setBrowser] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const siteGroup = useId()
  const mounted = useRef(false)
  const browserAttempt = useRef(null)
  const closeRef = useRef(onClose)
  useEffect(() => { closeRef.current = onClose }, [onClose])
  const polling = ['waiting', 'exchanging'].includes(browser?.status)

  const receive = useCallback((next, method, attemptId) => {
    if (!mounted.current || (attemptId && browserAttempt.current !== attemptId)) return
    if (next?.browser?.status === 'superseded') {
      browserAttempt.current = null
      setBrowser(null)
      setError('此次浏览器授权已结束。')
      return
    }
    setBrowser(next?.browser)
    if (next?.user && (method === 'login' || (attemptId && next.browser?.status === 'complete'))) {
      browserAttempt.current = null
      if (next.notice) showToast({ id: 'account-state-notice', tone: 'info', text: next.notice })
      else showToast({ id: 'account-connection', tone: 'success', text: `已连接攻玉账号：${next.user}` })
      closeRef.current()
    } else if (method === 'cancelBrowser' || next?.browser?.status === 'failed') {
      browserAttempt.current = null
    } else if (method === 'login' && next?.notice) {
      setError(next.notice)
    }
  }, [])

  const run = useCallback(async (method, input = {}) => {
    if (method === 'startBrowser') {
      browserAttempt.current = globalThis.crypto.getRandomValues(new Uint32Array(4)).join('-')
    }
    const attemptId = method === 'login' ? null : browserAttempt.current
    if (method !== 'login' && !attemptId) return
    setBusy(true)
    setError('')
    try {
      receive(await accountCall(method, attemptId ? { ...input, attemptId } : input), method, attemptId)
    } catch (e) {
      if (attemptId && browserAttempt.current !== attemptId) return
      if (method === 'startBrowser') browserAttempt.current = null
      if (mounted.current) setError(e.message)
    } finally {
      if (mounted.current) setBusy(false)
    }
  }, [accountCall, receive])

  useEffect(() => {
    mounted.current = true
    if (reauthorizeOrigin) void run('startBrowser', { origin: reauthorizeOrigin })
    return () => {
      mounted.current = false
      if (browserAttempt.current) {
        const attemptId = browserAttempt.current
        browserAttempt.current = null
        void accountCall('cancelBrowser', { attemptId }).catch(() => {})
      }
    }
  }, [accountCall, reauthorizeOrigin, run])

  useEffect(() => {
    if (!polling) return
    let active = true
    let timer = setTimeout(poll, 750)
    async function poll() {
      const attemptId = browserAttempt.current
      if (!attemptId) return
      try {
        const next = await accountCall('status', { attemptId })
        if (!active || attemptId !== browserAttempt.current) return
        setError('')
        receive(next, 'status', attemptId)
        if (['waiting', 'exchanging'].includes(next?.browser?.status)) timer = setTimeout(poll, 1000)
      } catch (e) {
        if (active && attemptId === browserAttempt.current) { setError(e.message); timer = setTimeout(poll, 2500) }
      }
    }
    return () => { active = false; clearTimeout(timer) }
  }, [accountCall, polling, receive])

  function act(method) {
    const origin = LOGIN_SITES[site].origin
    if (method === 'login') {
      setPassword('')
      setVisible(false)
      return run(method, { origin, identifier, password })
    }
    return run(method, method === 'startBrowser' ? { origin } : {})
  }

  function close() { closeRef.current() }

  return (
    <Modal open onClose={close} title={modal === 'password' ? '账号密码登录' : '连接攻玉账号'} closeLabel="关闭登录弹窗"
      description={modal === 'password' ? '使用攻玉账号的邮箱或手机号登录。' : '选择一种方式连接攻玉账号。'} className="jds-modal">
      <div className="jds-login">
        {!polling && <fieldset className="jds-login-sites" disabled={busy}>
          <legend>登录站点</legend>
          <div className="jds-login-site-options">
            {Object.entries(LOGIN_SITES).map(([id, { label, available }]) => (
              <label className="jds-login-site" key={id}>
                <input type="radio" name={siteGroup} value={id} checked={site === id} disabled={!available} onChange={() => setSite(id)} />
                <span>{label}{!available && <small>暂未开放</small>}</span>
              </label>
            ))}
          </div>
        </fieldset>}
        {modal === 'password' ? <form className="jds-login" onSubmit={event => { event.preventDefault(); void act('login') }}>
          <label className="jds-field"><span>邮箱或手机号</span><Input data-modal-autofocus autoComplete="username" required disabled={busy} value={identifier} onChange={e => setIdentifier(e.target.value)} placeholder="邮箱或 +86 手机号" /></label>
          <label className="jds-field"><span>密码</span><Input type={visible ? 'text' : 'password'} autoComplete="current-password" required disabled={busy} value={password} onChange={e => setPassword(e.target.value)} /></label>
          <div className="jds-actions"><Button size="sm" aria-pressed={visible} onClick={() => setVisible(!visible)}>{visible ? '隐藏密码' : '显示密码'}</Button></div>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? '正在登录…' : '登录并连接'}</Button>
          <Button disabled={busy} onClick={() => { setPassword(''); setVisible(false); setError(''); setModal('choose') }}>使用其他方式</Button>
        </form> : polling ? <>
          <div className="jds-card" role="status">
            <div className="jds-name">{browser.status === 'exchanging' ? '正在完成授权…' : '等待浏览器授权'}</div>
            <p className="jds-muted">请在浏览器中登录攻玉并确认授权，完成后此窗口会自动更新。</p>
          </div>
          {browser?.message && <p className="jds-muted">{browser?.message}</p>}
          <Button variant="primary" disabled={busy || browser.status === 'exchanging'} onClick={() => act('openBrowser')}>重新打开浏览器</Button>
          <Button disabled={busy} onClick={async () => { await act('cancelBrowser') }}>取消授权，使用其他方式</Button>
        </> : <>
          <Button data-modal-autofocus variant="primary" disabled={busy} onClick={() => act('startBrowser')}>{busy ? '正在打开浏览器…' : '在浏览器中授权登录'}</Button>
          <p className="jds-muted">可使用浏览器中已登录的攻玉账号，确认后自动返回。</p>
          <Button variant="outline" disabled={busy} onClick={() => { setError(''); setModal('password') }}>使用账号密码登录</Button>
          {browser?.status === 'failed' && <p role="alert">{browser?.message}</p>}
        </>}
        {error && <p role="alert">{error}</p>}
      </div>
    </Modal>
  )
}
