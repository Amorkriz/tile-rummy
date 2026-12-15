import test from 'node:test'
import assert from 'node:assert/strict'
import { advance, createGame } from '../engine.js'
import { publicMove, botDelay, pollDelay } from '../assets/turns.js'

function scenario(table, rack, opened=true) {
  const game=createGame(['A','B'],1,()=>0.99999)
  game.table=table
  game.turn=1
  game.players[1]={...game.players[1],rack,opened}
  game.pool=[66,67,68,69]
  return game
}
const play=(game,table)=>advance(game,{type:'play',table})

test('Opening and extension identify the physical tiles, including a second copy of a face',()=>{
  const before=scenario([[61,62,63]],[9,10,11,0],false)
  const after=play(before,[[61,62,63],[9,10,11]])
  const open=publicMove(before,after)
  assert.equal(open.kind,'open')
  assert.deepEqual(open.played,[9,10,11])
  assert.deepEqual(open.from,[])
  assert.deepEqual(open.to,[[9,10,11]])
  const a=scenario([[0,1,2],[9,10,11]],[12,30])
  const b=play(a,[[9,10,11,12],[0,1,2]])
  const extend=publicMove(a,b)
  assert.equal(extend.kind,'extend')
  assert.deepEqual(extend.from,[[9,10,11]])
  assert.deepEqual(extend.to,[[9,10,11,12]])
  assert.deepEqual(extend.played,[12])
})

test('Regrouping shows both changed sets, not the rest of the table',()=>{
  const a=scenario([[0,1,2,3,4,5],[26,27,28]],[16,29,6,7])
  const b=play(a,[[0,1,2],[3,16,29],[26,27,28],[4,5,6]])
  const move=publicMove(a,b)
  assert.equal(move.kind,'rearrange')
  assert.deepEqual(move.from,[[0,1,2,3,4,5]])
  assert.deepEqual(move.to,[[0,1,2],[3,16,29],[4,5,6]])
  assert.deepEqual(move.played,[16,29,6])
})

test('Only the count of draws and penalties is retained. Never query racks, drafts or pool',()=>{
  const before=scenario([], [2,3,4])
  for (const action of [{type:'draw'},{type:'timeout',dirty:true,table:[[2]]}]) {
    const after=advance(before,action)
    const noAccess=()=>assert.fail('private data was read')
    for(const game of [after]) {
      for (const field of ['pool','draft'])Object.defineProperty(game,field,{get:noAccess})
      for (const player of game.players) Object.defineProperty(player,'rack',{get:noAccess})
    }
    const move=publicMove(before,after)
    assert.deepEqual(move,{player:1,count:action.dirty?3:1,kind:action.type,
      automatic:false,exact:true,played:[],from:[],to:[]})
  }
  before.pool=[]
  assert.equal(publicMove(before,advance(before,{type:'draw'})).kind,'pass')
})

test('On reconnect or a missed snapshot show only the latest known action',()=>{
  const a=scenario([[0,1,2]],[3,6])
  const b=play(a,[[0,1,2,3]])
  b.table.push([51,50,49])
  for(const before of [null,a,{...a,turn:0},{...a,gameNo:2}]) {
    const move=publicMove(before,b,before!==a)
    assert.equal(move.exact,false)
    assert.equal(move.kind,'play')
    assert.deepEqual(move.played,[3])
    assert.deepEqual(move.from,[])
    assert.deepEqual(move.to,[[0,1,2,3]])
  }
  assert.equal(publicMove(b,a),null)
})

test('Pacing scales with complexity, remains bounded and accelerates polling only for consecutive bots',()=>{
  const draw=botDelay({played:[]})
  const play=botDelay({played:[1,2,3],to:[[1,2,3]],kind:'play'})
  const regroup=botDelay({played:[1,2,3],to:[[1,2,3]],kind:'rearrange'})
  assert.ok(draw>=2200&&draw<play&&play<regroup)
  assert.ok(botDelay({played:Array(100),to:Array(50)})<=4200)
  const room={game:{turn:0},seats:[{bot:false},{bot:true},{bot:true}]}
  assert.equal(pollDelay(room,false),850)
  room.game.turn=1
  assert.equal(pollDelay(room,false),500)
  assert.equal(pollDelay(room,true),3500)
  room.game.turn=2
  assert.equal(pollDelay(room,false),850)
  room.game.turn=1
  room.game.over=true
  assert.equal(pollDelay(room,false),850)
})
