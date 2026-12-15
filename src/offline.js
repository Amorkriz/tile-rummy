import { readFileSync as read, mkdirSync, writeFileSync } from 'node:fs'
import { build } from 'esbuild'

const svg = name => 'data:image/svg+xml;base64,'+read('assets/'+name+'.svg').toString('base64')
const css = read('styles.css','utf8').replace('assets/cloth.svg',svg('cloth'))
const {outputFiles} = await build({
  entryPoints:['app.js'],bundle:true,minify:true,write:false,format:'iife',legalComments:'inline'
})
const page = read('index.html','utf8')
  .replace('./assets/icon.svg',svg('icon'))
  .replace('<link rel="stylesheet" href="./styles.css">',()=>'<style>'+css+'</style>')
  .replace('<script type="module" src="./app.js"></script>',()=>'<script>'+outputFiles[0].text+'</script>')
mkdirSync('output',{recursive:true})
writeFileSync('output/以色列麻将.html',page+'\n<!--\n'+read('assets/three-license.txt','utf8')+'\n-->\n')
