// 构造 0.3.1 使用的原生会话落盘格式与用户文件。只在新建的隔离目录运行。
import assert from 'node:assert/strict'
import { mkdir,readFile,writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, relative } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import { createHash } from 'node:crypto'
const home=resolve(process.env.DSH_HOME)
assert.ok(relative(tmpdir(),home).startsWith('dsh-services-') && !relative(tmpdir(),home).includes('..'))
const cwd=join(home,'documents','deepseek-harness','default-workspace')
const id='session-980ec335-7aec-4c0c-9b09-3f2aec5c403a'
const log=join(home,'sessions','--'+cwd.replace(/[^a-z0-9_-]+/gi,'-').replace(/^-|-$/g,'')+'--',id,'session.v4.jsonl.zstd')
const file=join(cwd,'paper','original-notes.txt')
if(process.argv.includes('--verify')){
  assert.equal(await readFile(file,'utf8'),'upgrade fixture notes')
  const digest=createHash('sha256').update(await readFile(log)).digest('hex')
  assert.equal(digest,await readFile(join(home,'upgrade-fixture.sha256'),'utf8'))
  console.log('安装升级后，旧版会话日志与项目文件字节一致。')
} else {
  const now=Date.now()
  const history=[
    {type:'session',version:4,id,createdAt:now,cwd,isSeeded:false,delegationDepth:0,agentPreset:'standard'},
    {type:'model/selection',seq:0,time:now,data:{provider:'jadense',model:'auto'}},
    {type:'user/message',surfaceOp:'append',seq:1,time:now,data:{role:'user',id:'9951c082-2d2d-4118-9634-f1188e2af4ba',content:[{type:'text',text:'升级前保存的研究笔记'}],source:{kind:'user',rpcId:'dcc1fd53-3510-441e-854d-b04cd7bf6977',clientTimeZone:'Asia/Shanghai'}}},
    {type:'session/title',seq:2,time:now,data:{title:'DSH 0.3.1 保留会话',messageSeqs:[1],source:{kind:'fallback'}}},
  ]
  await mkdir(join(log,'..'),{recursive:true});await mkdir(join(file,'..'),{recursive:true})
  const workspaceId='d2e495d3-85c9-4be4-b625-5d84f2bbda41'
  const time=new Date(now).toISOString()
  const registry={unit:{name:'workspace',version:2},global:{initialized:true,workspaceIds:[workspaceId],archivedSessionIds:[],pinnedSessionIds:[],defaultWorkspaceId:workspaceId},
    tables:{workspaces:{[workspaceId]:{path:cwd,title:'default-workspace',sessionIds:[id],createdAt:time,updatedAt:time}}}}
  await mkdir(join(home,'storages'),{recursive:true})
  await writeFile(join(home,'storages','workspace.json'),JSON.stringify(registry),{flag:'wx'})
  await writeFile(log,Buffer.concat(history.map(row=>zstdCompressSync(JSON.stringify(row)+'\n'))),{flag:'wx'})
  await writeFile(file,'upgrade fixture notes',{flag:'wx'})
  await writeFile(join(home,'upgrade-fixture.sha256'),createHash('sha256').update(await readFile(log)).digest('hex'))
}

