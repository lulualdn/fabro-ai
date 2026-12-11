#!/bin/sh
# Banc d'essai dans la vraie fenêtre : scripts/eval-run.sh <modèle> <sortie.jsonl> [ids séparés par des virgules]
# Les réponses arrivent en morceaux (lignes « log:R|id|offset|… ») et sont recollées en une ligne JSON par tâche.
set -e
cd "$(dirname "$0")/.."
MODEL=$1; OUT=$(realpath -m "$2"); ONLY=${3:-}
TMP=$(mktemp -d); S=$TMP/eval.js
node -e "const t=require('./scripts/eval/tasks.json');process.stdout.write('window.__TASKS='+JSON.stringify(t)+';window.__MODEL='+JSON.stringify(process.argv[1])+';window.__ONLY='+JSON.stringify(process.argv[2]?process.argv[2].split(','):[])+';\n')" "$MODEL" "$ONLY" > $S
cat scripts/ui/eval.js >> $S
sh scripts/ui-shots.sh $S $TMP/shots | node -e "
const rl=require('readline').createInterface({input:process.stdin});const parts={};const fs=require('fs');
rl.on('line',(l)=>{let m=/^log:R\|([^|]+)\|(\d+)\|(.*)$/.exec(l);if(m){(parts[m[1]]=parts[m[1]]||[]).push([+m[2],m[3].replace(/\\\\n/g,'\\n')]);return;}
m=/^log:E\|(.+)$/.exec(l);if(m){const s=parts[m[1]].sort((a,b)=>a[0]-b[0]).map((x)=>x[1]).join('');fs.appendFileSync('$OUT',s+'\n');try{const j=JSON.parse(s);console.log('fait',j.id,j.secs+' s',j.error||'');}catch(e){console.log('fait',m[1],'(json cassé)');}}});"
