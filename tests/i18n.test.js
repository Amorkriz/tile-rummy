import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveLanguage,setLanguage,playerName,tiles,message} from '../assets/i18n.js'
import {validate} from '../engine.js'
import {createRooms} from '../server.js'

test('URL, saved preference and browser language are applied in that order',()=>{
  assert.equal(resolveLanguage('zh','en','en-US'),'zh')
  assert.equal(resolveLanguage('en','zh','zh-CN'),'en')
  assert.equal(resolveLanguage('other','en','zh-TW'),'en')
  assert.equal(resolveLanguage(null,null,'en-GB'),'en')
  assert.equal(resolveLanguage(null,null,'zh-Hant'),'zh')
})

test('Shared seats, bots and units switch languages without changing online nicknames',()=>{
  setLanguage('en')
  assert.equal(playerName('小岚',1,'room',false),'小岚')
  assert.equal(playerName('小岚2',1,'room',true),'Lan2')
  assert.equal(playerName('玩家 3',2,'shared'),'Player 3')
  assert.equal(playerName('你',0,'bot'),'You')
  assert.equal(tiles(1),'1 tile')
  assert.equal(tiles(3),'3 tiles')
  setLanguage('zh')
  assert.equal(playerName('小岚2',1,'room',true),'小岚2')
  assert.equal(playerName('Alex',1,'room',false),'Alex')
  assert.equal(tiles(2),'2 张')
})

test('Translate the actual engine and server errors including variable set numbers and points',()=>{
  const game={players:[{rack:[0,1,2,6],opened:false}],turn:0,table:[]}
  const validation=table=>message(validate(game,table).error)
  setLanguage('en')
  assert.equal(validation([[0,1,2]]),'24 more points to open.')
  assert.equal(validation([[0,1,2],[6]]),'Set 2 needs 3–13 tiles.')
  assert.equal(validation([[0,1,6]]),'Set 1 must be a run or group.')
  assert.equal(validation([[0,1,1]]),'A tile can only be used once.')
  const {execute}=createRooms()
  assert.throws(()=>execute('join',{name:'Alex',code:'123456'}),
    err=>message(err.message)==='Room not found or expired. Check the code.')
  assert.doesNotMatch(message('其他错误'),/\p{Script=Han}/u)
  setLanguage('zh')
  assert.equal(validation([[0,1,2]]),'破冰还差 24 点')
})
