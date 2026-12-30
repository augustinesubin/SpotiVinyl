"use strict";
const $ = n => document.getElementById(n);
const REDIRECT = location.origin + "/";
const SCOPES = [
  "streaming", "user-read-private", "user-read-email", "user-read-playback-state",
  "user-modify-playback-state", "user-read-currently-playing"
].join(" ");
const AUTH_KEY = "aural.spotify.auth.v1", PKCE_KEY = "aural.spotify.pkce.v1", CLIENT_KEY = "aural.spotify.client.v1";
let token = readSession(AUTH_KEY), clientId = localStorage.getItem(CLIENT_KEY) || "";
let player = null, sdkDevice = null, sdkPromise = null, refreshPromise = null, isConnected = false;
let current = null, anchor = {position:0, at:performance.now(), paused:true, duration:0};
let deviceMessage = "", pollHandle = null, searchSerial = 0, toastId = null, busyUntil = 0;
const record = $("record"), refRecord = $("record-reflection"), dialog = $("console");
const tonearm=$("tonearm");
const dial=record; // the platter itself is the physical rotary seek control
let displayAngle=0, phaseOffset=0, armAngle=0, lastFrame=performance.now();
const motionPreference=window.matchMedia("(prefers-reduced-motion: reduce)");
let interaction = null, seeking = false, seekSerial = 0, scrollSeekTimer = null, activePointer = null, lastDialSeconds = -1;
let pendingTrack = null;
const clamp = (x,min,max) => Math.max(min,Math.min(max,x));
$("redirect").value = REDIRECT;
$("client-id").value = clientId;
function readSession(key){try{return JSON.parse(sessionStorage.getItem(key)||"null")}catch{return null}}
function saveToken(value){token = value; sessionStorage.setItem(AUTH_KEY, JSON.stringify(value))}
function base64url(array){return btoa(String.fromCharCode(...array)).replaceAll("+","-").replaceAll("/","_").replaceAll("=","")}
function randomString(){return base64url(crypto.getRandomValues(new Uint8Array(48)))}
function notify(message){let el=$("toast");el.textContent=message;el.hidden=false;clearTimeout(toastId);toastId=setTimeout(()=>el.hidden=true,6500)}
function clock(ms){if(!Number.isFinite(ms))return "--:--";const sec=Math.max(0,Math.floor(ms/1000));return Math.floor(sec/60)+":"+String(sec%60).padStart(2,"0")}
function showConsole(which = isConnected ? "search":"setup"){ 
  $("setup-view").hidden=which!=="setup";$("search-view").hidden=which!=="search";
  if(!dialog.open)dialog.showModal(); if(which==="search")requestAnimationFrame(()=>$("search-input").focus()); 
}
function closeConsole(){if(dialog.open)dialog.close()}
function setDeviceStatus(message){deviceMessage=message;$("device-status").textContent=message}
function setUIConnection(value){
  isConnected=value;$("signal").classList.toggle("connected",value);$("screen-open").setAttribute("aria-label",value?"Choose a track":"Connect Spotify");
  if(!value){$("screen-mode").textContent="STANDBY";$("screen-title").textContent="SpotiVinyl";$("screen-title").classList.remove("track-name");$("screen-subtitle").textContent="VINYL PLAYER";$("screen-action").textContent="CONNECT SPOTIFY +";$("caption").textContent="Touch the display to connect Spotify";$("help-button").textContent="Setup"}
  else{$("screen-mode").textContent="CONNECTED";$("screen-title").textContent="SpotiVinyl";$("screen-title").classList.remove("track-name");$("screen-subtitle").textContent="SELECT A RECORD";$("screen-action").textContent="SEARCH SPOTIFY +";$("caption").textContent="Touch the display to choose a song · Drag or scroll the vinyl to seek";$("help-button").textContent="Search";renderTrack()}
}
function trackFromSdk(item){
  if(!item?.uri)return null;
  const matching=current?.uri===item.uri?current:null;
  if(!item.name&&!matching)return null;
  return {id:item.id||item.uri,uri:item.uri,name:item.name||matching?.name||"",artist:item.artists?.map(a=>a.name).join(", ")||matching?.artist||"",art:item.album?.images?.[0]?.url||matching?.art||"",duration:item.duration_ms||matching?.duration||anchor.duration||0}
}
function trackFromApi(item){
  if(!item||item.type==="episode")return null;return {id:item.id||item.uri,uri:item.uri,name:item.name,artist:item.artists?.map(a=>a.name).join(", ")||"",art:item.album?.images?.[0]?.url||"",duration:item.duration_ms||0}
}
function setArtwork(url){for(const el of [$("album-art"),$("album-reflection")]){if(url){if(el.src!==url)el.src=url;el.hidden=false}else{el.removeAttribute("src");el.hidden=true}}}
function renderTrack(){
  if(current){$("screen-title").textContent=current.name;$("screen-title").classList.add("track-name");$("screen-subtitle").textContent=current.artist;$("screen-mode").textContent=anchor.paused?"PAUSED":"PLAYING";$("screen-action").textContent="CHOOSE RECORD +";$("caption").textContent=current.name+" · "+current.artist;setArtwork(current.art);}
  else if(isConnected){$("screen-title").textContent="SpotiVinyl";$("screen-title").classList.remove("track-name");$("screen-subtitle").textContent="SELECT A RECORD";$("screen-mode").textContent="CONNECTED";$("screen-action").textContent="SEARCH SPOTIFY +";$("caption").textContent="Touch the display to choose a song · Drag or scroll the vinyl to seek";setArtwork("")}
  else{setArtwork("")}
  $("live-led").classList.toggle("on",!!current&&!anchor.paused);
  $("play-button-label").textContent=current&&!anchor.paused?"PAUSE":"PLAY";
  $("play-icon").textContent=current&&!anchor.paused?"Ⅱ":"▶";
  dial.setAttribute("aria-disabled",!current||!anchor.duration ? "true":"false");
  dial.setAttribute("aria-valuemax",Math.max(0,Math.ceil(anchor.duration/1000)));
  $("restart").disabled=!current||!anchor.duration;
}
function positionNow(){return Math.max(0,Math.min(anchor.duration || 0,anchor.position+(anchor.paused?0:performance.now()-anchor.at)))}
function updatePlayback(t, position, duration, paused){
  if(!t)return;
  // Ignore stale position updates while the user is previewing a seek.
  if(seeking||interaction||Date.now()<busyUntil){
    if(current&&t.uri===current.uri)return;
    if(pendingTrack&&t.uri!==pendingTrack.uri)return;
    if(seeking||interaction){cancelInteraction();seekSerial++;seeking=false;}
  }
  if(current?.uri!==t.uri){phaseOffset=0;lastDialSeconds=-1;}
  current=t;
  anchor={position:Number(position)||0,at:performance.now(),duration:Number(duration)||t.duration||0,paused:!!paused};
  renderTrack()
}
function animation(){
  // One revolution per 1.8 seconds = 33 1/3 RPM. During a scrub the visual
  // position follows the user's preview; during rewind it sweeps backwards.
  const frameTime=performance.now();
  let pos=interaction?.target??positionNow();
  let degrees=interaction?.visualAngle??(pos/1800*360+phaseOffset);
  if(interaction?.type==="rewind"){
    const t=clamp((frameTime-interaction.start)/interaction.length,0,1);
    const ease=1-Math.pow(1-t,3);
    pos=interaction.from*(1-ease);
    degrees=interaction.phase-interaction.turns*ease;
    interaction.target=pos;
    interaction.visualAngle=degrees;
  }
  displayAngle=degrees;
  record.style.transform="rotate("+degrees+"deg)";
  refRecord.style.transform="rotate("+degrees+"deg)";
  const fraction=anchor.duration?clamp(pos/anchor.duration,0,1):0;
  // The parked arm swings left to land on the grooves, then gradually travels
  // inward as playback progresses. It returns to its rest whenever paused.
  const playing=!!current&&!anchor.paused&&!interaction;
  const frameDelta=Math.min(100,frameTime-lastFrame);lastFrame=frameTime;
  const reduced=motionPreference.matches;
  const desiredArm=playing?17+fraction*17:0;
  armAngle=reduced?desiredArm:armAngle+(desiredArm-armAngle)*(1-Math.exp(-frameDelta/180));
  tonearm.style.transform="rotate("+armAngle+"deg)";
  tonearm.classList.toggle("engaged",playing);
  $("screen").classList.toggle("scrubbing",!!interaction);
  $("screen-mode").textContent=interaction?.type==="rewind"?"REWIND":interaction?"SEEKING":current?(anchor.paused?"PAUSED":"PLAYING"):(isConnected?"CONNECTED":"STANDBY");
  $("screen-time").textContent=current?clock(pos):"00:00";
  $("screen-duration").textContent=current?clock(anchor.duration):"--:--";
  $("screen-progress").style.width=(fraction*100)+"%";
  const secs=Math.floor(pos/1000);
  if(lastDialSeconds!==secs){dial.setAttribute("aria-valuenow",secs);dial.setAttribute("aria-valuetext",current?clock(pos)+" of "+clock(anchor.duration):"No track selected");lastDialSeconds=secs;}
  requestAnimationFrame(animation)
}
requestAnimationFrame(animation);
async function beginAuth(){
  clientId=$("client-id").value.trim();if(!/^[A-Za-z0-9_-]{16,128}$/.test(clientId)){notify("Please paste a valid Spotify Client ID.");return}
  localStorage.setItem(CLIENT_KEY,clientId);
  const verifier=randomString(), state=randomString();
  const challenge=base64url(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verifier))));
  sessionStorage.setItem(PKCE_KEY,JSON.stringify({verifier,state,clientId,redirect:REDIRECT}));
  const q=new URLSearchParams({client_id:clientId,response_type:"code",redirect_uri:REDIRECT,scope:SCOPES,state,code_challenge_method:"S256",code_challenge:challenge});
  location.assign("https://accounts.spotify.com/authorize?"+q.toString())
}
async function tokenRequest(form){
 const res=await fetch("https://accounts.spotify.com/api/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(form)});
 const data=await res.json().catch(()=>({}));if(!res.ok)throw Error(data.error_description||data.error||"Spotify authorization failed ("+res.status+").");return data
}
async function callback(){
 const q=new URLSearchParams(location.search);if(!q.has("code")&&!q.has("error"))return false;
 const saved=readSession(PKCE_KEY);history.replaceState({},document.title,location.pathname);
 sessionStorage.removeItem(PKCE_KEY);
 if(!saved||q.get("state")!==saved.state)throw Error("The authorization session expired or did not match. Connect again.");
 if(q.has("error"))throw Error("Spotify authorization was not completed: "+q.get("error"));
 clientId=saved.clientId;
 const result=await tokenRequest({grant_type:"authorization_code",code:q.get("code"),redirect_uri:saved.redirect,client_id:clientId,code_verifier:saved.verifier});
 saveToken({...result,client_id:clientId,expires_at:Date.now()+result.expires_in*1000});
 return true
}
async function validToken(){
 if(!token)throw Error("Connect Spotify first.");
 if(token.access_token&&Date.now()<token.expires_at-45000)return token.access_token;
 if(!token.refresh_token)throw Error("Session expired. Reconnect Spotify.");
 if(!refreshPromise)refreshPromise=tokenRequest({grant_type:"refresh_token",refresh_token:token.refresh_token,client_id:token.client_id||clientId}).then(data=>{saveToken({...token,...data,expires_at:Date.now()+data.expires_in*1000});return token.access_token}).finally(()=>{refreshPromise=null});
 return refreshPromise
}
async function api(path,options={},retry=true){
 const access=await validToken();
 const res=await fetch("https://api.spotify.com/v1"+path,{...options,headers:{Authorization:"Bearer "+access,...(options.body?{"Content-Type":"application/json"}:{})}});
 if(res.status===401&&retry){token.expires_at=0;return api(path,options,false)}
 if(res.status===204)return null;
 const data=await res.json().catch(()=>null);
 if(!res.ok){const message=data?.error?.message||"Spotify returned "+res.status;
 const err=Error(message);err.status=res.status;throw err}return data
}
async function loadSDK(){
 if(window.Spotify?.Player)return;
 if(!sdkPromise)sdkPromise=new Promise((resolve,reject)=>{
  let timeout=setTimeout(()=>reject(Error("Web Playback SDK did not load.")),15000);
  window.onSpotifyWebPlaybackSDKReady=()=>{clearTimeout(timeout);resolve()};
  const script=document.createElement("script");script.src="https://sdk.scdn.co/spotify-player.js";script.async=true;
  script.onerror=()=>{clearTimeout(timeout);reject(Error("Your browser blocked the Spotify player."))};
  document.head.append(script)
 });return sdkPromise
}
async function connectSDK(){
 try{await loadSDK();if(!isConnected)return;
   player=new Spotify.Player({name:"SpotiVinyl",getOAuthToken: cb=>validToken().then(cb).catch(e=>{notify(e.message);setDeviceStatus("Reconnect Spotify to continue.")}),volume:0.65});
   player.addListener("ready",({device_id})=>{sdkDevice=device_id;setDeviceStatus("SpotiVinyl · ready to play");});
   player.addListener("not_ready",()=>{sdkDevice=null;setDeviceStatus("The browser player is unavailable. An active Spotify device can be used instead.")});
   player.addListener("player_state_changed",state=>{if(!state)return;let t=trackFromSdk(state.track_window?.current_track);if(t)updatePlayback(t,state.position,state.duration,state.paused)});
   for(const err of ["initialization_error","authentication_error","account_error","playback_error"])player.addListener(err,({message})=>{console.warn(err,message);if(err!=="playback_error")sdkDevice=null;setDeviceStatus(err==="account_error"?"Premium is required for browser playback.":"Player unavailable: "+message);notify(message)});
   player.addListener("autoplay_failed",()=>notify("Your browser blocked automatic playback. Tap Play / Pause."));
   if(!await player.connect())setDeviceStatus("Unable to create browser player. You can try an active Spotify device.")
 }catch(err){console.warn(err);setDeviceStatus("Browser player unavailable. Open Spotify on a device and choose a song.");}
}
async function pollPlayback(){
 if(!isConnected||Date.now()<busyUntil||seeking||interaction)return;
 try{
  // SDK state provides the browser device's authoritative timeline, Web API
  // supplies metadata when a different Spotify Connect device is active.
  let sdkState = null;if(player&&sdkDevice)sdkState=await player.getCurrentState().catch(()=>null);
  if(sdkState){const t=trackFromSdk(sdkState.track_window?.current_track);if(t){updatePlayback(t,sdkState.position,sdkState.duration||t.duration,sdkState.paused);return}}
  const state=await api("/me/player");if(state?.item){
   const t=trackFromApi(state.item);if(t)updatePlayback(t,state.progress_ms,t.duration,!state.is_playing);
  }else if(current&&!anchor.paused){anchor={...anchor,position:positionNow(),at:performance.now(),paused:true};renderTrack()}
 }catch(err){if(err.status===401)notify("Your Spotify session expired. Reconnect.");if(err.status===403)setDeviceStatus("Spotify denied playback access. Check your app permissions and Premium subscription.");}
}
async function connectSession(){
 await validToken();setUIConnection(true);
 setDeviceStatus("Connecting your browser player…");
 connectSDK();pollPlayback();clearInterval(pollHandle);pollHandle=setInterval(pollPlayback,2500)
}
async function searchSongs(){
  const q=$("search-input").value.trim();if(!q)return;
  const serial=++searchSerial;
  $("search-status").textContent="Searching Spotify…";$("results").replaceChildren();
  try{
    const data=await api("/search?"+new URLSearchParams({q,type:"track",limit:"10"}));
    if(serial!==searchSerial)return;
    const tracks=(data?.tracks?.items||[]).filter(Boolean).map(trackFromApi).filter(Boolean);
    $("search-status").textContent=tracks.length?"Select a song":"No tracks found.";
    for(const track of tracks){
      const btn=document.createElement("button");btn.type="button";btn.className="track-result";
      if(track.art){const img=document.createElement("img");img.src=track.art;img.alt="";btn.append(img)}else{let art=document.createElement("span");art.className="fallback-art";btn.append(art)}
      const details=document.createElement("span");details.className="track-text";
      const name=document.createElement("div");name.className="track-title";name.textContent=track.name;const artist=document.createElement("div");artist.className="track-artist";artist.textContent=track.artist;
      details.append(name,artist);const duration=document.createElement("span");duration.className="track-duration";duration.textContent=clock(track.duration);
      btn.append(details,duration);btn.addEventListener("click",()=>playTrack(track,btn));$("results").append(btn);
    }
  }catch(err){if(serial===searchSerial)$("search-status").textContent="Search failed: "+err.message}
}
async function playTrack(track,button){
 // This call is intentionally made during the user's click gesture, prior to
 // awaiting network requests, to comply with browser media autoplay rules.
 if(player&&sdkDevice)player.activateElement().catch(()=>{});
 if(button)button.disabled=true;
 busyUntil=Date.now()+4500;
 try{
   pendingTrack=track;
   let id=sdkDevice;
   if(!id){
     const devices=(await api("/me/player/devices"))?.devices||[];
     id=devices.find(d=>d.is_active&&!d.is_restricted)?.id||devices.find(d=>!d.is_restricted)?.id;
     if(!id)throw Error("No Spotify device is ready. Open Spotify on a device, or wait for SpotiVinyl to connect.");
   }
   await api("/me/player/play?device_id="+encodeURIComponent(id),{method:"PUT",body:JSON.stringify({uris:[track.uri],position_ms:0})});
   phaseOffset=0;current=track;anchor={position:0,duration:track.duration,at:performance.now(),paused:true};renderTrack();
   closeConsole();notify("Record selected. Waiting for Spotify playback…");
   pendingTrack=null;busyUntil=Date.now()+650;setTimeout(pollPlayback,750)
 }catch(err){$("search-status").textContent="Could not play: "+err.message;notify(err.message)}
 finally{pendingTrack=null;if(button)button.disabled=false}
}
async function togglePlayback(){
 if(!isConnected||!current){showConsole();return}
 if(seeking||interaction)return;
 if(player&&sdkDevice)player.activateElement().catch(()=>{});
 try{
   const pos=positionNow(), pause=!anchor.paused;
   const s=player&&sdkDevice?await player.getCurrentState().catch(()=>null):null;
   if(s){if(pause)await player.pause();else await player.resume()}
   else await api("/me/player/"+(pause?"pause":"play"),{method:"PUT"});
   anchor={...anchor,position:pos,at:performance.now(),paused:pause};renderTrack()
 }catch(err){notify("Playback: "+err.message)}
}
function cancelInteraction(){
  if(scrollSeekTimer){clearTimeout(scrollSeekTimer);scrollSeekTimer=null;}
  if(activePointer!==null){const pointer=activePointer;activePointer=null;try{if(dial.hasPointerCapture(pointer))dial.releasePointerCapture(pointer);}catch{}}
  interaction=null;dial.classList.remove("dragging");record.classList.remove("rewinding");
}
function seekAvailable(){return isConnected&&current&&anchor.duration>0&&!seeking;}
function limitSeek(ms){return clamp(Math.round(ms),0,Math.max(0,anchor.duration-1));}
async function applySeek(ms,visualAngle=displayAngle,resetPhase=false){
  if(!seekAvailable()){cancelInteraction();return;}
  const track=current, paused=anchor.paused, target=limitSeek(ms), serial=++seekSerial;
  seeking=true;busyUntil=Date.now()+1500;
  // Keep the chosen position visible until the player acknowledges the seek.
  interaction={type:"pending",target,visualAngle};
  try{
    const sdkState=player&&sdkDevice?await player.getCurrentState().catch(()=>null):null;
    if(sdkState?.track_window?.current_track?.uri===track.uri){
      await player.seek(target);
    }else{
      await api("/me/player/seek?"+new URLSearchParams({position_ms:String(target)}),{method:"PUT"});
    }
    if(serial!==seekSerial||current?.uri!==track.uri)return;
    phaseOffset=resetPhase?0:visualAngle-target/1800*360;
    anchor={position:target,duration:anchor.duration,at:performance.now(),paused};
    busyUntil=Date.now()+650;
  }catch(err){
    if(serial===seekSerial){notify("Could not seek: "+err.message);busyUntil=0;}
  }finally{
    if(serial===seekSerial){seeking=false;cancelInteraction();renderTrack();setTimeout(pollPlayback,800);}
  }
}
function dialAngle(e){
  const r=dial.getBoundingClientRect();
  return Math.atan2(e.clientY-r.top-r.height/2,e.clientX-r.left-r.width/2)*180/Math.PI;
}
function deltaAngle(next,prev){return ((next-prev+540)%360)-180;}
function previewSeek(target){
  const next=limitSeek(target);
  const prior=interaction?.target??positionNow();
  const angle=interaction?.visualAngle??displayAngle;
  interaction={type:"scrub",target:next,visualAngle:angle+(next-prior)*360/anchor.duration};
}
function beginDrag(e){
  if(e.button!==undefined&&e.button!==0)return;
  if(!isConnected||!current){showConsole();return;}
  if(!seekAvailable()||interaction?.type==="rewind")return;
  e.preventDefault();
  if(scrollSeekTimer){clearTimeout(scrollSeekTimer);scrollSeekTimer=null;}
  activePointer=e.pointerId;
  dial.setPointerCapture(e.pointerId);dial.classList.add("dragging");dial.focus();
  const target=interaction?.target??positionNow();
  interaction={type:"drag",target,angle:dialAngle(e),visualAngle:displayAngle,moved:false};
}
function moveDrag(e){
  if(activePointer!==e.pointerId||interaction?.type!=="drag")return;
  const a=dialAngle(e), delta=deltaAngle(a,interaction.angle);
  interaction.angle=a;
  if(Math.abs(delta)>.3)interaction.moved=true;
  const prev=interaction.target;
  interaction.target=limitSeek(prev+delta*anchor.duration/360);
  interaction.visualAngle+=(interaction.target-prev)*360/anchor.duration;
}
function endDrag(e,cancel=false){
  if(activePointer!==e.pointerId||interaction?.type!=="drag")return;
  const {target,moved,visualAngle}=interaction;
  activePointer=null;dial.classList.remove("dragging");
  try{if(dial.hasPointerCapture(e.pointerId))dial.releasePointerCapture(e.pointerId)}catch{}
  if(cancel||!moved){cancelInteraction();return;}
  applySeek(target,visualAngle);
}
dial.addEventListener("pointerdown",beginDrag);
dial.addEventListener("pointermove",moveDrag);
dial.addEventListener("pointerup",e=>endDrag(e));
dial.addEventListener("pointercancel",e=>endDrag(e,true));
dial.addEventListener("lostpointercapture",e=>endDrag(e,true));
dial.addEventListener("wheel",e=>{
  if(!seekAvailable()||interaction?.type==="rewind"||activePointer!==null)return;
  e.preventDefault();
  const step=e.deltaY>0?5000:-5000;
  previewSeek((interaction?.target??positionNow())+step);
  clearTimeout(scrollSeekTimer);
  scrollSeekTimer=setTimeout(()=>{scrollSeekTimer=null;if(interaction?.type==="scrub")applySeek(interaction.target,interaction.visualAngle)},180);
},{passive:false});
dial.addEventListener("keydown",e=>{
  if(!seekAvailable()||activePointer!==null||interaction?.type==="rewind")return;
  let target=interaction?.target??positionNow();
  if(e.key==="ArrowRight"||e.key==="ArrowUp")target+=5000;
  else if(e.key==="ArrowLeft"||e.key==="ArrowDown")target-=5000;
  else if(e.key==="Home")target=0;
  else if(e.key==="End")target=anchor.duration-1;
  else return;
  e.preventDefault();previewSeek(target);
  clearTimeout(scrollSeekTimer);
  scrollSeekTimer=setTimeout(()=>{scrollSeekTimer=null;if(interaction?.type==="scrub")applySeek(interaction.target,interaction.visualAngle)},180);
});
async function restartTrack(){
  if(!isConnected||!current){showConsole();return;}
  if(!seekAvailable()||interaction?.type==="rewind")return;
  if(activePointer!==null)return;
  const from=interaction?.target??positionNow();
  cancelInteraction();
  const phase=((displayAngle%360)+360)%360;
  // Two full reverse rotations plus the current phase, ending at exactly zero.
  // Do not play or reverse protected audio; only the physical control animation.
  const length=motionPreference.matches?0:780;
  const rewind={type:"rewind",target:from,from,phase,turns:phase+720,start:performance.now(),length:Math.max(length,1)};
  interaction=rewind;
  record.classList.add("rewinding");
  if(length)await new Promise(resolve=>setTimeout(resolve,length));
  if(interaction!==rewind)return;
  await applySeek(0,0,true);
}
function disconnect(){
  cancelInteraction();seeking=false;seekSerial++;
  clearInterval(pollHandle);if(player)player.disconnect();player=null;sdkDevice=null;token=null;sessionStorage.removeItem(AUTH_KEY);sessionStorage.removeItem(PKCE_KEY);
  phaseOffset=0;current=null;anchor={position:0,at:performance.now(),paused:true,duration:0};$("results").replaceChildren();$("search-status").textContent="Search for a song to place it on the platter.";
  setUIConnection(false);renderTrack();showConsole("setup");notify("Disconnected from SpotiVinyl.")
}
$("connect-form").addEventListener("submit",e=>{e.preventDefault();beginAuth().catch(e=>notify(e.message))});
$("copy-redirect").addEventListener("click",async()=>{try{await navigator.clipboard.writeText(REDIRECT);notify("Redirect URI copied.")}catch{$("redirect").select();notify("Select and copy the Redirect URI.")}});
$("screen-open").addEventListener("click",()=>showConsole());
$("restart").addEventListener("click",restartTrack);
$("help-button").addEventListener("click",()=>showConsole());
$("close-console").addEventListener("click",closeConsole);
$("current-track").addEventListener("click",closeConsole);
$("disconnect").addEventListener("click",disconnect);
$("play-toggle").addEventListener("click",togglePlayback);
$("search-form").addEventListener("submit",e=>{e.preventDefault();searchSongs()});
dialog.addEventListener("click",e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeConsole()}});
(async()=>{try{const cameBack=await callback();if(token){clientId=token.client_id||clientId;await connectSession();if(cameBack)showConsole("search")}else {setUIConnection(false);renderTrack()}}catch(err){token=null;sessionStorage.removeItem(AUTH_KEY);setUIConnection(false);notify(err.message);showConsole("setup")}})();
