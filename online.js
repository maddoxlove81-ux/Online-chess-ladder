import { Chess } from 'chess.js';
import { createClient } from '@supabase/supabase-js';
const game=new Chess();
const board=document.querySelector('#board');
const spriteCols={k:0,q:1,r:2,b:3,n:4,p:5};
let selected=null, legal=[], flipped=false, busy=false, pendingPromotion=null, gameRun=0;
const PROFILE_KEY='chessLadderProfileV1';
const freshProfile=()=>({rating:100,played:0,placementScore:0,w:0,d:0,l:0});
let profile=freshProfile();
try{
 const stored=JSON.parse(localStorage.getItem(PROFILE_KEY)||'null');
 if(stored&&typeof stored==='object'){
  profile={...freshProfile(),...stored};
  for(const key of ['rating','played','placementScore','w','d','l'])profile[key]=Number.isFinite(Number(profile[key]))?Number(profile[key]):freshProfile()[key];
  profile.rating=Math.max(100,Math.min(4000,Math.round(profile.rating)));
  profile.played=Math.max(0,Math.floor(profile.played));
 }
}catch(err){console.warn('Could not load saved Chess Ladder rating.',err);profile=freshProfile();}
function save(){try{localStorage.setItem(PROFILE_KEY,JSON.stringify(profile));}catch(err){console.warn('Could not save Chess Ladder rating.',err);}}
// These are the exact Chess.com sound-file URLs supplied by the user.
const soundUrls={
 start:'https://images.chesscomfiles.com/chess-themes/sounds/_MP3_/default/game-start.mp3',
 end:'https://images.chesscomfiles.com/chess-themes/sounds/_MP3_/default/game-end.mp3',
 capture:'https://images.chesscomfiles.com/chess-themes/sounds/_MP3_/default/capture.mp3',
 castle:'https://images.chesscomfiles.com/chess-themes/sounds/_MP3_/default/castle.mp3',
 premove:'https://images.chesscomfiles.com/chess-themes/sounds/_MP3_/default/premove.mp3',
 self:'https://images.chesscomfiles.com/chess-themes/sounds/_MP3_/default/move-self.mp3',
 opponent:'https://images.chesscomfiles.com/chess-themes/sounds/_MP3_/default/move-opponent.mp3',
 check:'https://images.chesscomfiles.com/chess-themes/sounds/_MP3_/default/move-check.mp3',
 promote:'https://images.chesscomfiles.com/chess-themes/sounds/_MP3_/default/promote.mp3',
 notify:'https://images.chesscomfiles.com/chess-themes/sounds/_MP3_/default/notify.mp3',
 illegal:'https://images.chesscomfiles.com/chess-themes/sounds/_MP3_/default/illegal.mp3',
 ten:'https://images.chesscomfiles.com/chess-themes/sounds/_MP3_/default/tenseconds.mp3'
};
const soundPlayers={};
function playSound(name){
 const url=soundUrls[name];if(!url)return;
 try{
  let player=soundPlayers[name];
  if(!player){player=new Audio(url);player.preload='auto';soundPlayers[name]=player;}
  player.pause();player.currentTime=0;
  const result=player.play();
  if(result&&typeof result.catch==='function')result.catch(err=>console.warn('Could not play sound '+name,err));
 }catch(err){console.warn('Could not play sound '+name,err);}
}
function playMoveSound(move,side){
 if(game.isCheckmate()){
  playSound('check');
  setTimeout(()=>playSound('end'),180);
 }else if(game.isCheck()){
  playSound('check');
 }else if(move.promotion){
  playSound('promote');
 }else if(move.flags&&(move.flags.includes('k')||move.flags.includes('q'))){
  playSound('castle');
 }else if(move.captured){
  playSound('capture');
 }else{
  playSound(side==='self'?'self':'opponent');
 }
}
// Warm the browser's media cache. Playback still begins on a player action,
// because browsers commonly block audio that starts without user interaction.
for(const name of Object.keys(soundUrls)){
 const a=new Audio();a.preload='auto';a.src=soundUrls[name];soundPlayers[name]=a;
}
function renderProfile(){
 document.querySelector('#rating').textContent=profile.rating;
 document.querySelector('#played').textContent=profile.played<3?`${profile.played} / 3 placement games`:`${profile.played} games`;
 document.querySelector('#record').textContent=`${profile.w} W · ${profile.d} D · ${profile.l} L`;
 const mode=document.querySelector('#difficulty').value;
 const target=Math.max(100,profile.rating+(mode==='harder'?150:mode==='easier'?-150:0));
 document.querySelector('#botrating').textContent=`Bot target: around ${target} ELO`;
 document.querySelector('#ratingnote').textContent=profile.played<3?`Placement game ${profile.played+1} of 3. Your first rating will be 100–300, based on your results.`:'Placement complete. Your rating now changes using an Elo-style result calculation.';
}
function render(){
 board.innerHTML='';
 const files=flipped?'hgfedcba':'abcdefgh', ranks=flipped?'12345678':'87654321';
 const lastMove=game.history({verbose:true}).slice(-1)[0];
 for(let ri=0;ri<8;ri++)for(let fi=0;fi<8;fi++){
  const file=files[fi],rank=ranks[ri],sq=file+rank,piece=game.get(sq),el=document.createElement('button');
  el.className='square '+((ri+fi)%2===0?'light':'dark');el.dataset.square=sq;
  if(selected===sq)el.classList.add('selected');
  if(lastMove&&lastMove.from===sq)el.classList.add('last-from');
  if(lastMove&&lastMove.to===sq)el.classList.add('last-to');
  const move=legal.find(m=>m.to===sq);
  if(move)el.classList.add(piece?'capture':'target');
  if(fi===0){const c=document.createElement('span');c.className='coord';c.textContent=rank;el.append(c)}
  if(piece){
   const p=document.createElement('span');p.className='piece '+(piece.color==='w'?'white':'black');
   const col=spriteCols[piece.type],row=piece.color==='w'?0:1;
   p.style.backgroundPosition=`${col/5*100}% ${row*100}%`;
   
   el.append(p);
  }
  el.addEventListener('click',()=>clickSquare(sq));board.append(el);
 }
 let statusText;
 if(onlineGame){
  if(game.isGameOver())statusText=game.isCheckmate()?(game.turn()==='w'?'Checkmate — Black wins.':'Checkmate — White wins.'):'Game drawn.';
  else statusText=game.turn()===(onlineColor==='white'?'w':'b')?'Your turn.':'Opponent’s turn…';
 }else{
  statusText=game.isGameOver()?(game.isCheckmate()?(game.turn()==='w'?'Checkmate — bot wins.':'Checkmate — you win!'):'Game drawn.'):busy?'Bot is thinking…':game.turn()==='w'?'Your turn — choose a white piece.':'Bot to move.';
 }
 document.querySelector('#status').textContent=statusText;
 const sans=game.history();document.querySelector('#moves').textContent=sans.length?sans.map((m,i)=>(i%2===0?`${Math.floor(i/2)+1}. `:'')+m).join('  '):'No moves yet.';
}
function clickSquare(sq){
 const ownColor=onlineGame?(onlineColor==='white'?'w':'b'):'w';
 if(busy||pendingPromotion||game.isGameOver()||game.turn()!==ownColor)return;
 if(selected){
  const m=legal.find(x=>x.to===sq);
  if(m){
   if(m.promotion){pendingPromotion={from:selected,to:sq};showPromotionChooser();}
   else completePlayerMove(selected,sq,'q');
   return;
  }
 }
 const p=game.get(sq);
 if(p&&p.color===ownColor){selected=sq;legal=game.moves({square:sq,verbose:true});}
 else{selected=null;legal=[];}
 render();
}
function showPromotionChooser(){
 const host=document.querySelector('#promotionHost');
 host.innerHTML='<div class="promotion-choice" role="dialog" aria-label="Choose promotion piece"><strong>Promote to:</strong>'+[['q','Queen'],['r','Rook'],['b','Bishop'],['n','Knight']].map(([v,n])=>`<button data-piece="${v}" aria-label="${n}" title="${n}">${({q:'♕',r:'♖',b:'♗',n:'♘'})[v]}</button>`).join('')+'</div>';
 host.querySelectorAll('button').forEach(btn=>btn.onclick=()=>{if(!pendingPromotion)return;const p=pendingPromotion;const choice=btn.dataset.piece;pendingPromotion=null;host.innerHTML='';completePlayerMove(p.from,p.to,choice);});
}
function completePlayerMove(from,to,promotion){
 if(onlineGame){submitOnlineMove(from,to,promotion);return;}
 const played=game.move({from,to,promotion});playMoveSound(played,'self');
 selected=null;legal=[];render();
 if(game.isGameOver())finish();else botTurn();
}
function evaluateMove(m){
 let score=(m.captured?({p:1,n:3,b:3.2,r:5,q:9}[m.captured]||0)*1.5:0);
 if(m.promotion)score+=8;
 if(m.san.includes('+'))score+=1.3;
 if(m.san.includes('#'))score+=100;
 return score+Math.random()*.25;
}
function botTurn(){
 const runId=gameRun;
 busy=true;render();setTimeout(()=>{
  // Ignore a delayed bot move if the player has started another game.
  if(runId!==gameRun)return;
  const moves=game.moves({verbose:true});if(!moves.length){busy=false;finish();render();return}
  const mode=document.querySelector('#difficulty').value;
  const skill=mode==='harder'?0.88:mode==='easier'?0.28:0.58;
  const ranked=moves.map(m=>({m,score:evaluateMove(m)})).sort((a,b)=>b.score-a.score);
  let chosen;
  if(Math.random()<skill)chosen=ranked[Math.floor(Math.random()*Math.min(3,ranked.length))].m;
  else chosen=moves[Math.floor(Math.random()*moves.length)];
  const played=game.move({from:chosen.from,to:chosen.to,promotion:'q'});playMoveSound(played,'opponent');busy=false;selected=null;legal=[];render();if(game.isGameOver())finish();
 },450);
}
function finish(){
 if(finish.recorded)return;
 finish.recorded=true;
 const score=game.isCheckmate()?(game.turn()==='b'?1:0):.5;
 if(score===1)profile.w++;else if(score===0)profile.l++;else profile.d++;
 if(profile.played<3){
  profile.placementScore=(Number(profile.placementScore)||0)+score;
  profile.played++;
  // Provisional rating rises after every placement win; after game three it is finalized in 100–300.
  profile.rating=Math.max(100,Math.min(300,100+Math.round(200*profile.placementScore/3)));
 }else{
  const mode=document.querySelector('#difficulty').value;
  const opponent=Math.max(100,profile.rating+(mode==='harder'?150:mode==='easier'?-150:0));
  const expected=1/(1+Math.pow(10,(opponent-profile.rating)/400));
  profile.rating=Math.max(100,Math.min(4000,Math.round(profile.rating+32*(score-expected))));
  profile.played++;
 }
 save();renderProfile();render();
}

document.querySelector('#new').onclick=()=>{
 if(onlineGame){setOnlineStatus('You are in an online game. Finish or leave it before starting a practice game.');return;}
 gameRun++;
 busy=false;
 finish.recorded=false;
 pendingPromotion=null;
 const promotionHost=document.querySelector('#promotionHost');
 if(promotionHost)promotionHost.innerHTML='';
 game.reset();
 selected=null;
 legal=[];
 renderProfile();
 render();
 playSound('start');
};
document.querySelector('#undo').onclick=()=>{if(busy)return;game.undo();if(game.turn()==='b')game.undo();selected=null;legal=[];render()};
document.querySelector('#flip').onclick=()=>{flipped=!flipped;render()};
document.querySelector('#difficulty').onchange=renderProfile;
renderProfile();render();

let supabaseClient=null, onlineUser=null, onlineGame=null, onlineColor=null, gameChannel=null, matchTimer=null, onlineBusy=false;
const onlineStatus=document.querySelector('#onlineStatus');
function setOnlineStatus(message){if(onlineStatus)onlineStatus.textContent=message;}
function setOnlineButtons(enabled){for(const id of ['playOnline','createRoom','joinRoom'])document.querySelector('#'+id).disabled=!enabled;document.querySelector('#cancelOnline').disabled=enabled;}
async function onlineRequest(path,body){
 const session=(await supabaseClient.auth.getSession()).data.session;
 const response=await fetch(path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(session?{Authorization:'Bearer '+session.access_token}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const data=await response.json();if(!response.ok)throw new Error(data.error||'Online request failed.');return data;
}
async function refreshOnlineProfile(){
 try{const data=await onlineRequest('/api/profile');if(data.profile){profile.rating=data.profile.rating;profile.played=data.profile.games_played;profile.w=data.profile.wins;profile.d=data.profile.draws;profile.l=data.profile.losses;save();renderProfile();}}catch(e){console.warn(e);}
}
async function initOnline(){
 try{
  const configResponse=await fetch('/api/config');const config=await configResponse.json();if(!configResponse.ok)throw new Error(config.error||'Supabase is not configured.');
  supabaseClient=createClient(config.url,config.key);
  let session=(await supabaseClient.auth.getSession()).data.session;
  if(!session){const signed=await supabaseClient.auth.signInAnonymously();if(signed.error)throw signed.error;session=signed.data.session;}
  onlineUser=session.user;setOnlineButtons(true);setOnlineStatus('You’re connected. Find an opponent or create a friend room.');await refreshOnlineProfile();
 }catch(e){setOnlineStatus('Online play setup needed: '+(e.message||'Could not connect.'));console.error(e);}
}
function stopGameChannel(){if(gameChannel&&supabaseClient)supabaseClient.removeChannel(gameChannel);gameChannel=null;}
function applyOnlineGame(row){
 if(!row)return;
 const previousPgn=onlineGame&&onlineGame.id===row.id?(onlineGame.pgn||''):null;
 onlineGame=row;
 // Restore the full move history so last-move highlights and move history remain visible.
 if(row.pgn&&row.pgn.trim()){
  try{game.loadPgn(row.pgn);}catch(err){console.warn('Could not restore online move history; loading current position.',err);game.load(row.fen);}
 }else{
  game.load(row.fen);
 }
 selected=null;legal=[];busy=false;
 // Play a sound only when a genuinely new move arrives, not on the initial board load.
 if(previousPgn!==null&&(row.pgn||'')!==previousPgn){
  const lastMove=game.history({verbose:true}).slice(-1)[0];
  if(lastMove){
   const myColor=onlineColor==='white'?'w':'b';
   playMoveSound(lastMove,lastMove.color===myColor?'self':'opponent');
  }
 }
 if(onlineColor==='black')flipped=true;
 document.querySelector('#new').disabled=true;document.querySelector('#undo').disabled=true;
 render();
 if(row.status==='completed'){
  const outcome=row.result==='draw'?'The game ended in a draw.':row.result==='white'?'White wins!':'Black wins!';
  setOnlineStatus(outcome+' Your online rating has been updated.');
  refreshOnlineProfile();
 }else if(row.status==='active'){
  setOnlineStatus('Game started! You are playing '+onlineColor+'.');
 }
}
async function leaveOnlineGame(){
 if(!onlineGame){setOnlineStatus('You are not in an online game.');return;}
 stopGameChannel();
 if(matchTimer){clearInterval(matchTimer);matchTimer=null;}
 onlineGame=null;onlineColor=null;onlineBusy=false;busy=false;selected=null;legal=[];pendingPromotion=null;
 const host=document.querySelector('#promotionHost');if(host)host.innerHTML='';
 gameRun++;game.reset();finish.recorded=false;
 document.querySelector('#new').disabled=false;document.querySelector('#undo').disabled=false;
 document.querySelector('#leaveOnline').disabled=true;
 document.querySelector('#onlineRoom').textContent='';
 setOnlineButtons(true);
 render();setOnlineStatus('You left the online game. You can start another game or find a new opponent.');
}
document.querySelector('#leaveOnline').addEventListener('click',leaveOnlineGame);
async function watchOnlineGame(gameId){
 stopGameChannel();
 const {data,error}=await supabaseClient.from('chess_games').select('*').eq('id',gameId).single();
 if(error)throw error;
 if(!data.black_player){setOnlineStatus('Room created. Waiting for your friend to join…');}
 applyOnlineGame(data);
 gameChannel=supabaseClient.channel('chess-game-'+gameId,{config:{presence:{key:onlineUser.id}}})\n .on('presence',{event:'leave'},payload=>{if(payload.key!==onlineUser.id&&onlineGame&&onlineGame.status==='active')setOnlineStatus('Your opponent disconnected or left the game. You can leave this game using the Leave game button.');})\n .on('postgres_changes',{event:'UPDATE',schema:'public',table:'chess_games',filter:'id=eq.'+gameId},payload=>{
  const row=payload.new;if(row.status==='active'||row.status==='completed')applyOnlineGame(row);
 }).subscribe(async status=>{if(status==='SUBSCRIBED'){try{await gameChannel.track({user_id:onlineUser.id,joined_at:new Date().toISOString()});}catch(e){console.warn('Could not publish online presence.',e);}}});
 document.querySelector('#leaveOnline').disabled=false;
}
async function startMatchedGame(info){
 if(matchTimer){clearInterval(matchTimer);matchTimer=null;}
 const {data,error}=await supabaseClient.from('chess_games').select('*').eq('id',info.game_id).single();if(error)throw error;
 onlineColor=info.color;await watchOnlineGame(info.game_id);applyOnlineGame(data);
}
async function findOnlineOpponent(){
 if(!supabaseClient||onlineBusy)return;onlineBusy=true;setOnlineButtons(false);setOnlineStatus('Looking for another player… keep this page open.');
 try{
  const check=async()=>{const {data,error}=await supabaseClient.rpc('chess_find_match');if(error)throw error;if(data.state==='matched'){await startMatchedGame(data);onlineBusy=false;return true;}return false;};
  if(await check())return;
  matchTimer=setInterval(async()=>{try{if(await check()){clearInterval(matchTimer);matchTimer=null;}}catch(e){clearInterval(matchTimer);matchTimer=null;onlineBusy=false;setOnlineButtons(true);setOnlineStatus(e.message);}},2200);
  document.querySelector('#cancelOnline').disabled=false;
 }catch(e){onlineBusy=false;setOnlineButtons(true);setOnlineStatus(e.message);}
}
async function cancelOnlineSearch(){
 if(matchTimer){clearInterval(matchTimer);matchTimer=null;}
 if(supabaseClient)await supabaseClient.rpc('chess_leave_queue');
 onlineBusy=false;setOnlineButtons(true);setOnlineStatus('Search cancelled.');
}
async function createFriendRoom(){
 try{setOnlineButtons(false);const {data,error}=await supabaseClient.rpc('chess_create_friend_game');if(error)throw error;onlineColor='white';document.querySelector('#onlineRoom').textContent=data.room_code;setOnlineStatus('Share this code with your friend: '+data.room_code);await watchOnlineGame(data.game_id);document.querySelector('#cancelOnline').disabled=false;}
 catch(e){setOnlineButtons(true);setOnlineStatus(e.message);}
}
async function joinFriendRoom(){
 const code=document.querySelector('#roomCodeInput').value.trim().toUpperCase();if(code.length!==6){setOnlineStatus('Enter the 6-character room code first.');return;}
 try{setOnlineButtons(false);const {data,error}=await supabaseClient.rpc('chess_join_friend_game',{p_room_code:code});if(error)throw error;onlineColor='black';document.querySelector('#onlineRoom').textContent='';await watchOnlineGame(data.game_id);}
 catch(e){setOnlineButtons(true);setOnlineStatus(e.message);}
}
async function submitOnlineMove(from,to,promotion){
 if(onlineBusy)return;onlineBusy=true;setOnlineStatus('Sending your move…');
 try{const result=await onlineRequest('/api/move',{gameId:onlineGame.id,from,to,promotion});applyOnlineGame(result.game);if(result.ratings){const mine=result.ratings.find(p=>p.player_id===onlineUser.id);if(mine){profile.rating=mine.rating;profile.played=mine.games_played;profile.w=mine.wins;profile.d=mine.draws;profile.l=mine.losses;save();renderProfile();}}}
 catch(e){setOnlineStatus(e.message);}
 finally{onlineBusy=false;}
}
document.querySelector('#playOnline').addEventListener('click',findOnlineOpponent);
document.querySelector('#cancelOnline').addEventListener('click',cancelOnlineSearch);
document.querySelector('#createRoom').addEventListener('click',createFriendRoom);
document.querySelector('#joinRoom').addEventListener('click',joinFriendRoom);
initOnline();

let startSoundPlayed=false;
document.addEventListener('pointerdown',()=>{if(!startSoundPlayed){startSoundPlayed=true;playSound('start');}},{once:true});
