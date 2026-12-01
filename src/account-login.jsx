// 设置和科研工坊共用同一套宿主登录流程。发起弹窗负责轮询并在关闭时取消自己发起的授权。
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { showToast } from './toast.jsx'

/** 账号事件由 accountCall 发布；弹窗只管理本次登录，不改变调用处的页面选择。 */
export function AccountLoginDialog({ accountCall, onClose }) {
  const [browser, setBrowser] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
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
    if (next?.user && next.browser?.status === 'complete') {
      browserAttempt.current = null
      if (next.notice) showToast({ id: 'account-state-notice', tone: 'info', text: next.notice })
      else showToast({ id: 'account-connection', tone: 'success', text: `已连接攻玉账号：${next.user}` })
      closeRef.current()
    } else if (method === 'cancelBrowser' || next?.browser?.status === 'failed') {
      browserAttempt.current = null
    }
  }, [])

  const run = useCallback(async (method, input = {}) => {
    if (method === 'startBrowser') {
      browserAttempt.current = globalThis.crypto.getRandomValues(new Uint32Array(4)).join('-')
    }
    const attemptId = browserAttempt.current
    if (!attemptId) return
    setBusy(true)
    setError('')
    try {
      receive(await accountCall(method, { ...input, attemptId }), method, attemptId)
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
    // 延后一轮启动以避开 StrictMode 的临时挂载，用户点击连接后直接打开系统浏览器。
    let active = true
    void Promise.resolve().then(() => { if (active) return run('startBrowser') })
    return () => {
      active = false
      mounted.current = false
      if (browserAttempt.current) {
        const attemptId = browserAttempt.current
        browserAttempt.current = null
        void accountCall('cancelBrowser', { attemptId }).catch(() => {})
      }
    }
  }, [accountCall, run])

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

  function close() { closeRef.current() }

  return (
    <Modal open onClose={close} title="连接攻玉账号" closeLabel="关闭登录弹窗"
      description="请在系统浏览器中登录攻玉中国站，完成后将自动返回。" className="jds-modal">
      <div className="jds-login">
        {polling ? <>
          <div className="jds-card" role="status">
            <div className="jds-name">{browser.status === 'exchanging' ? '正在完成授权…' : '等待浏览器授权'}</div>
            <p className="jds-muted">请在浏览器中登录攻玉并确认授权，完成后此窗口会自动更新。</p>
          </div>
          {browser?.message && <p className="jds-muted">{browser?.message}</p>}
          <Button variant="primary" disabled={busy || browser.status === 'exchanging'} onClick={() => run('openBrowser')}>重新打开浏览器</Button>
          <Button disabled={busy} onClick={close}>取消</Button>
        </> : <>
          {browser?.status === 'failed' || error
            ? <Button variant="primary" disabled={busy} onClick={() => run('startBrowser')}>重新登录</Button>
            : <p role="status">正在打开浏览器…</p>}
          {browser?.status === 'failed' && <p role="alert">{browser?.message}</p>}
        </>}
        {error && <p role="alert">{error}</p>}
      </div>
    </Modal>
  )
}
