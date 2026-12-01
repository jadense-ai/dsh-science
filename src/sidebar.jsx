// 用 DSH 会话上下文呈现科研服务，个人数据只在对应标签打开时请求。
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Input, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import { ChoiceMenu, Feedback, Tabs, useLoad } from './panel-controls.jsx'
import { SkillLibrary } from './skill-library.jsx'
import { Favorites } from './favorites.jsx'
import { FolderTree } from './folder-tree.jsx'
import { EmptyState } from './empty-state.jsx'
import { openProjectMigrationModal, ProjectMigrationModalHost } from './project-migration-modal.jsx'
import { showToast } from './toast.jsx'

export function SearchKeys({ call }) {
  const state = useLoad(useCallback(() => call('searchKeys'), [call]))
  const [ref, pick] = useState('OPENALEX_API_KEY'),
    [key, edit] = useState('')
  async function save(value) {
    try {
      await call('saveSearchKey', { ref, value })
      edit('')
      state.refresh()
      showToast({
        id: 'search-key-save',
        tone: 'success',
        text: value ? '本机文献检索密钥已保存' : '已清除该检索源密钥',
      })
    } catch (e) {
      showToast({ id: 'search-key-err', tone: 'error', text: e.message })
    }
  }
  return (
    <section className="jds-section" aria-label="本机文献检索凭据">
      <h3 className="jds-heading">本机文献检索凭据</h3>
      <div className="jds-option-row">
        <span>检索源</span>
        <ChoiceMenu
          label="检索源"
          value={ref}
          change={(v) => {
            pick(v)
            edit('')
          }}
          options={Object.entries({
            OPENALEX_API_KEY: 'OpenAlex',
            NCBI_API_KEY: 'PubMed',
            SEMANTIC_SCHOLAR_API_KEY: 'Semantic Scholar',
            SERPAPI_API_KEY: 'Google Scholar · SerpApi',
          }).map(([id, label]) => ({ id, label }))}
        />
      </div>
      <label className="jds-field">
        个人 API Key
        <Input type="password" autoComplete="off" value={key} onChange={(e) => edit(e.target.value)} />
      </label>
      {state.data && <span className="jds-muted">{state.data[ref] ? '已配置' : '未配置'}</span>}
      <div className="jds-actions">
        <Button disabled={!key.trim()} onClick={() => save(key)}>保存</Button>
        <Button disabled={!state.data?.[ref]} onClick={() => save('')}>清除</Button>
      </div>
      <Feedback state={state} />
    </section>
  )
}
const fileTargets = [
  { id: 'cwd', label: '对话工作目录' },
  { id: 'project', label: '项目目录' },
]
function LocalPicker({ call, target, choose }) {
  const [dirs, open] = useState([''])
  const path = dirs[dirs.length - 1]
  const state = useLoad(useCallback(() => call('local', { target, path }), [call, target, path]))
  return (
    <div className="jds-section">
      {path && (
        <Button size="sm" onClick={() => open(dirs.slice(0, -1))}>
          上一级
        </Button>
      )}
      <Feedback state={state} />
      {state.data?.length === 0 && <EmptyState kind="files" title="此目录为空" compact />}
      {state.data?.map((file) => (
        <Button
          key={file.path}
          size="sm"
          onClick={() => (file.directory ? open([...dirs, file.path]) : choose(file.path))}
        >
          {file.name}
          {file.directory && ' ›'}
        </Button>
      ))}
    </div>
  )
}

function Cloud({ call }) {
  const [query, search] = useState('')
  const [folderId, folder] = useState(''),
    [target, dest] = useState('cwd'),
    [path, choose] = useState('')
  const [action, setAction] = useState(null),
    [file, pick] = useState(null),
    [browse, show] = useState(false)
  const [message, status] = useState(''),
    [busy, work] = useState(false)
  // 目录展开和文件列表可能同时读取同一层，共享进行中的请求。重新进入目录时读取最新内容。
  const requests = useMemo(() => new Map(), [call])
  const readFolder = useCallback(id => {
    if (!requests.has(id)) {
      requests.set(id, call('cloud', { action: 'list', folderId: id }).finally(() => requests.delete(id)))
    }
    return requests.get(id)
  }, [call, requests])
  const loadChildren = useCallback(async id => (await readFolder(id)).folders.filter(row => !row.system_kind), [readFolder])
  const state = useLoad(useCallback(() => query
    ? call('cloud', { action: 'list', folderId, query }) : readFolder(folderId), [call, folderId, query, readFolder]))
  const folders = state.data?.folders.filter(f => !f.system_kind) ?? []
  function selectFolder(id) {
    folder(id)
    search('')
  }
  const roots = useLoad(
    useCallback(() => (action ? call('locations') : Promise.resolve(null)), [call, action]),
  )
  function begin(next, entry) {
    setAction(next)
    pick(entry)
    status('')
    choose('')
    show(false)
  }
  async function transfer() {
    work(true)
    status('')
    try {
      const result = await call('cloud', { action, id: file?.id, path, target, folderId })
      const text = action === 'upload' ? '已上传 ' + result.filename : '已下载到 ' + result.path
      const dlPath = action === 'download' ? result.path : ''
      setAction(null)
      state.refresh()
      showToast({
        id: 'cloud-transfer',
        tone: 'success',
        text,
        actions: dlPath
          ? [{
              label: '复制路径',
              variant: 'subtle',
              onClick: () => {
                navigator.clipboard?.writeText(dlPath).catch(() => {})
                showToast({ id: 'copy-local-path', tone: 'success', text: '已复制本地保存路径' })
              },
            }]
          : [],
      })
    } catch (error) {
      status(error.message)
    } finally {
      work(false)
    }
  }
  return (
    <FolderTree label="云盘目录" rootLabel="我的云盘" value={folderId} onChange={selectFolder}
      breadcrumbs={state.data?.breadcrumbs} loadChildren={loadChildren}
      action={<>
        <Button size="sm" variant="outline" onClick={() => openProjectMigrationModal({ source: 'research' })}>项目迁移</Button>
        <Button size="sm" variant="outline" onClick={() => begin('upload')}>上传</Button>
      </>}>
      <Input type="search" aria-label="搜索文件" placeholder="搜索文件" value={query} onChange={(e) => search(e.target.value)} />
      <Feedback state={state} />
      {query && folders.map((f) => (
        <Button key={f.id} className="jds-folder" onClick={() => selectFolder(f.id)}>
          {f.name} ›
        </Button>
      ))}
      {state.data?.files?.map((f) => (
        <div className="jds-list-row" key={f.id}>
          <span className="jds-grow">{f.filename || f.original_filename || f.title || f.name}</span>
          <Button size="sm" onClick={() => begin('download', f)}>
            下载
          </Button>
        </div>
      ))}
      {state.data && !state.data.files.length && (!query || !folders.length) && (
        <EmptyState kind={query ? 'search' : 'files'}
          title={query ? '没有匹配的文件' : folders.length ? '此目录仅含子文件夹' : '此目录为空'}
          hint={query ? '试试其他文件名。' : folders.length ? '从「目录」选择子文件夹查看文件。' : '点击「上传」将本地文件保存到这里。'} />
      )}
      <Modal
        open={Boolean(action)}
        title={action === 'upload' ? '上传云文件' : '下载云文件'}
        onClose={() => !busy && setAction(null)}
        closeLabel="关闭"
        className="jds-modal"
      >
        {action && (
          <div className="jds-section">
            <div className="jds-option-row">
              <span>{action === 'upload' ? '本地目录' : '保存位置'}</span>
              <ChoiceMenu
                label="本地目录"
                value={target}
                options={fileTargets}
                change={(v) => {
                  dest(v)
                  choose('')
                  show(false)
                }}
              />
            </div>
            <Feedback state={roots} />
            {roots.data && <p className="jds-muted">{roots.data[target]}</p>}
            {action === 'upload' ? (
              <>
                <Input
                  aria-label="上传本地文件"
                  placeholder="文件相对路径"
                  value={path}
                  onChange={(e) => choose(e.target.value)}
                />
                <Button size="sm" disabled={!roots.data} onClick={() => show(!browse)}>
                  浏览本地文件
                </Button>
                {browse && (
                  <LocalPicker
                    key={target}
                    call={call}
                    target={target}
                    choose={(v) => {
                      choose(v)
                      show(false)
                    }}
                  />
                )}
              </>
            ) : (
              <span>{file?.filename || file?.name}</span>
            )}
            {message && <p role="alert">{message}</p>}
            <Button
              variant="primary"
              disabled={busy || !roots.data || (action === 'upload' && !path)}
              onClick={transfer}
            >
              {busy ? '正在传输…' : action === 'upload' ? '确认上传' : '确认下载'}
            </Button>
          </div>
        )}
      </Modal>
    </FolderTree>
  )
}

function Lab({ call }) {
  const [query, edit] = useState(''),
    [id, select] = useState(null)
  const state = useLoad(
    useCallback(
      () => call('lab', id ? { action: 'read', id } : { action: 'list', query }),
      [call, id, query],
    ),
  )
  return (
    <div className="jds-section jds-view">
      {id ? (
        <Button onClick={() => select(null)}>返回实验资源</Button>
      ) : (
        <Input
          aria-label="搜索实验资源"
          placeholder="搜索实验资源"
          value={query}
          onChange={(e) => edit(e.target.value)}
        />
      )}
      <Feedback state={state} />
      {state.data?.items?.map((r) => (
        <Button key={r.id} onClick={() => select(r.id)}>
          {r.name} · {r.resourceType}
        </Button>
      ))}
      {state.data?.items?.length === 0 && (
        <EmptyState kind={query ? 'search' : 'lab'} title={query ? '没有匹配的资源' : '暂无实验资源'}
          hint={query ? '可以换个资源名称或标签再试。' : '在攻玉中添加实验资源后，即可在这里查看。'} />
      )}
      {state.data?.resource && (
        <>
          <strong>{state.data.resource.name}</strong>
          <p>
            {[
              state.data.resource.resourceType,
              state.data.resource.status,
              state.data.resource.location,
              state.data.resource.manufacturer,
              state.data.resource.model,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <p>{state.data.resource.description}</p>
          {state.data.resource.tags?.length > 0 && (
            <p>{state.data.resource.tags.map((t) => t.name).join('、')}</p>
          )}
          {Object.entries(state.data.resource.properties || {}).map(([key, value]) => (
            <div key={key}>
              <strong>{key}</strong> {typeof value === 'string' ? value : JSON.stringify(value)}
            </div>
          ))}
        </>
      )}
    </div>
  )
}

// 所有云分类共享账号状态；切换账号时按宿主连接版本隔离旧列表和迟到的回执。
function CloudStorage({ storage, call, accountCall, accountEvent, renderAccountLogin, openPaperReader }) {
  const [account, setAccount] = useState(null)
  const [statusError, setStatusError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [denied, setDenied] = useState(null)
  const [login, setLogin] = useState(null)
  const latest = useRef(null)
  const retry = () => setAttempt(value => value + 1)
  const closeLogin = useCallback(() => setLogin(null), [])

  useEffect(() => {
    let active = true
    let receivedEvent = false
    const apply = view => {
      if (!active || !view || view.connectionVersion < latest.current?.connectionVersion) return
      latest.current = view
      setAccount(view)
      setStatusError('')
    }
    const receive = ({ detail }) => {
      receivedEvent = true
      apply(detail)
    }
    window.addEventListener(accountEvent, receive)
    setStatusError('')
    accountCall('status').then(view => {
      if (!receivedEvent) apply(view)
    }).catch(error => {
      if (active && !receivedEvent) {
        setAccount(null)
        setStatusError(error.message)
      }
    })
    return () => {
      active = false
      window.removeEventListener(accountEvent, receive)
    }
  }, [accountCall, accountEvent, attempt])

  // 云端明确拒绝当前身份时重新读取连接；网络错误仍交给对应分类的原地重试。
  const version = account?.connectionVersion
  const origin = account?.origin
  const cloudCall = useCallback(async (method, input) => {
    try {
      return await call(method, input)
    } catch (error) {
      if (latest.current?.user && latest.current.connectionVersion === version && latest.current.origin === origin) {
        if (error.status === 401 || error.code === 'AUTH_REQUIRED' || error.code === 'AUTH_EXPIRED') {
          setAttempt(value => value + 1)
        } else if (error.code === 'insufficient_scope' && ['list', 'folders'].includes(input?.action)) {
          setDenied({ storage, version, origin })
        }
      }
      throw error
    }
  }, [call, storage, version, origin])

  const needsScope = Boolean(denied && denied.storage === storage && denied.version === version && denied.origin === origin)
  let content
  if (statusError) {
    content = <Feedback state={{ error: statusError, refresh: retry }} />
  } else if (!account) {
    content = <p className="jds-muted" role="status">正在读取连接状态…</p>
  } else if (!account.user || needsScope) {
    content = <EmptyState kind="cloud" title={needsScope ? '需要补充授权' : '尚未连接云存储'}
      hint={needsScope ? '当前连接缺少读取此分类的权限。' : '连接后可在这里查看云文件、论文收藏和实验资源。'}
      action={<Button variant="primary" onClick={() => setLogin({ origin: needsScope ? origin : undefined })}>
        {needsScope ? '更新授权' : '连接攻玉'}
      </Button>} />
  } else {
    content = <React.Fragment key={origin + '/' + version}>
      {storage === '文件' ? <Cloud call={cloudCall} /> : storage === '论文收藏'
        ? <Favorites call={cloudCall} onOpenReader={openPaperReader} /> : <Lab call={cloudCall} />}
    </React.Fragment>
  }
  return <>{content}{login && renderAccountLogin(closeLogin, login.origin)}</>
}

function applyNavigationTarget(target, selectTab, selectLibrary, selectStorage) {
  if (!target) return
  if (target.tab) selectTab(target.tab)
  if (target.library) selectLibrary(target.library)
  if (target.storage) selectStorage(target.storage)
}

export function ResearchPanel({
  researchCall,
  accountCall,
  renderAccount,
  renderAccountLogin,
  accountEvent,
  sessionId,
  openHelpTab,
  navigationEvent,
  consumeNavigation,
  openPaperReader,
  openMigratedWorkspace,
  openLibraryMain,
}) {
  const [tab, selectTab] = useState('技能库')
  const [library, selectLibrary] = useState('首页')
  const [storage, selectStorage] = useState('文件')
  useEffect(() => {
    applyNavigationTarget(consumeNavigation?.(), selectTab, selectLibrary, selectStorage)
    if (!navigationEvent) return
    const handleNavigate = ({ detail }) => {
      consumeNavigation?.()
      applyNavigationTarget(detail, selectTab, selectLibrary, selectStorage)
    }
    window.addEventListener(navigationEvent, handleNavigate)
    return () => window.removeEventListener(navigationEvent, handleNavigate)
  }, [consumeNavigation, navigationEvent])
  const call = useCallback((method, input = {}) => researchCall(method, { ...input, sessionId }), [sessionId, researchCall])
  const sections = {
    技能库: { values: ['首页', '开源项目'], value: library === '开源项目' ? '开源项目' : '首页', onChange: selectLibrary },
    云存储: { values: ['文件', '论文收藏', '实验资源'], value: storage, onChange: selectStorage },
  }
  return <section aria-label="科研工坊" className="jds-workbench jds-research-panel">
    <Tabs value={tab} onChange={selectTab} secondary={sections[tab]}>
      <React.Fragment key={sessionId}>
        {tab === '技能库' && <SkillLibrary call={call} section={library} onOpenHelp={openHelpTab} />}
        {tab === '云存储' && <CloudStorage storage={storage} call={call} accountCall={accountCall}
          accountEvent={accountEvent} renderAccountLogin={renderAccountLogin} openPaperReader={openPaperReader} />}
        {tab === '账号信息' && renderAccount()}
      </React.Fragment>
    </Tabs>
    <ProjectMigrationModalHost
      hostScope="research"
      researchCall={call}
      accountCall={accountCall}
      accountEvent={accountEvent}
      onOpenWorkspace={openMigratedWorkspace}
      onOpenLibraryMain={openLibraryMain}
      onJumpToAccount={() => selectTab('账号信息')}
    />
  </section>
}
