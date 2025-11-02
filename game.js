/* Letter Tiles — kontrastreiche Candy-Optik + roter Blitz & sauberer GameOver/Restart
   - Priorität: unterste Blase zuerst
   - Blasen: solide Farbe, weiße Outline (kein Verlauf)
   - Flash bei falscher Eingabe: Canvas kurz roter Rand + halbtransparente Overlay
   - GameOver: rotes Overlay DOM mit Restart-Button
   - Pop sound: versucht sounds/pop.mp3, fallback WebAudio beep
*/

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const hud = document.getElementById('hud');
const scoreEl = document.getElementById('score');
const progressBar = document.getElementById('progress-bar');
const overlay = document.getElementById('overlay');
const finalText = document.getElementById('finalText');
const restartBtn = document.getElementById('restart-btn');
const playBtn = document.getElementById('playBtn');
const startScreen = document.getElementById('start-screen');
const hint = document.getElementById('hint');

let objects = [];
let score = 0;
let level = 1;
let nextLevelScore = 15;
let speed = 1;
let running = false;
let gameOver = false;
let flashTimer = 0;       // overlay flash alpha timer (frames)
let borderFlashTimer = 0; // CSS border glow timer (ms)
let restartButtonRect = null;

// color palette (more intense, no black)
const COLORS = ['#FF4D6D','#FFB347','#4DD1FF','#9D4DFF','#4DFF73','#FF6BC7'];

// pre-try load audio elements (optional)
const popAudio = new Audio('sounds/pop.mp3');
const gameOverAudio = new Audio('sounds/gameover.mp3');
let audioEnabled = true;
popAudio.addEventListener('error', ()=>{ /* ignore */ });
gameOverAudio.addEventListener('error', ()=>{ /* ignore */ });

// WebAudio fallback function
function playBeep(freq = 650, duration = 0.18, type = 'sine') {
  try {
    const A = window.AudioContext || window.webkitAudioContext;
    const ac = new A();
    const o = ac.createOscillator();
    const g = ac.createGain();
    o.type = type;
    o.frequency.value = freq;
    o.connect(g);
    g.connect(ac.destination);
    g.gain.setValueAtTime(0.001, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.12, ac.currentTime + 0.01);
    o.start();
    g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + duration);
    o.stop(ac.currentTime + duration + 0.02);
    // close context after done
    setTimeout(()=> ac.close(), (duration+0.05)*1000);
  } catch (e) {
    // ignore if not supported
  }
}

// word pool (short words & single letters)
const WORDS = [
  "HI","SUN","MOON","CAT","DOG","RUN","PLAY","FAST","GO","CODE",
  "FUN","GAME","TYPE","JAVA","POP","KEY","WIN","TRY","BOX","UP",
  "SKY","ART","JOY","LOVE","STAR","BOLD","MIND","WAVE","LIGHT"
];
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split('');

// util: random color
function randColor(){ return COLORS[Math.floor(Math.random()*COLORS.length)]; }

// draw a solid bubble (no gradient) with white stroke and small highlight
function drawBubble(b){
  ctx.beginPath();
  ctx.arc(b.x, b.y, b.radius, 0, Math.PI*2);
  ctx.fillStyle = b.color;
  ctx.fill();

  // white stroke
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  // small glossy dot (top-left)
  ctx.beginPath();
  ctx.arc(b.x - b.radius*0.28, b.y - b.radius*0.28, Math.max(4, b.radius*0.16), 0, Math.PI*2);
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  ctx.fill();

  // text: typed part in muted light, remaining in white-ish for contrast
  ctx.font = `${Math.max(18, Math.floor(b.radius * 0.9))}px Fredoka One`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const typed = b.text.slice(0, b.progress);
  const remaining = b.text.slice(b.progress);
  // measure typed width to offset remaining correctly
  ctx.fillStyle = '#f0eaf5'; // typed muted
  if(typed.length) ctx.fillText(typed, b.x - ctx.measureText(remaining).width/2, b.y);
  ctx.fillStyle = '#ffffff'; // remaining bright
  ctx.fillText(remaining, b.x + ctx.measureText(typed).width/2, b.y);
}

// create a bubble (word or letter). ensure no overlap horizontally with others near top area
function createBubble(){
  const wordChance = Math.min(0.12 + level * 0.04, 0.85);
  const isWord = Math.random() < wordChance;
  const text = isWord ? WORDS[Math.floor(Math.random()*WORDS.length)] : LETTERS[Math.floor(Math.random()*LETTERS.length)];

  // radius depends on text length but within limits
  const base = 30;
  const radius = Math.min(56, base + text.length * 6);

  const color = randColor();

  // try find non-overlapping x position (limited attempts)
  let x, ok=false;
  const margin=12;
  for(let attempt=0; attempt<60; attempt++){
    x = Math.random()*(canvas.width - 2*radius - margin*2) + radius + margin;
    ok = true;
    for(const o of objects){
      // avoid placing too close horizontally when y is near top
      if(Math.abs(o.x - x) < (o.radius + radius + 10) && Math.abs(o.y - 0) < 80){
        ok=false; break;
      }
    }
    if(ok) break;
  }
  if(ok){
    const b = {
      text,
      x,
      y: -radius - 6,
      radius,
      color,
      progress: 0,
    };
    objects.push(b);
  }
}

// main loop
function update(){
  if(!running) return;
  // clear
  ctx.clearRect(0,0,canvas.width,canvas.height);

  // spawn
  if(Math.random() < 0.011 + level*0.0012) createBubble();

  // move & draw (we iterate copy to avoid mutation issues)
  for(let i = objects.length - 1; i >= 0; i--){
    const b = objects[i];
    b.y += speed;
    drawBubble(b);
    // check bottom (if any bubble crosses bottom boundary -> game over)
    if(b.y + b.radius > canvas.height - 12){
      triggerGameOver();
      return;
    }
  }

  // flash overlay if wrong input
  if(flashTimer > 0){
    ctx.fillStyle = 'rgba(255,0,0,0.18)';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    flashTimer--;
  }

  requestAnimationFrame(update);
}

// handle input: prioritize lowest bubble (largest y) first
document.addEventListener('keydown', (ev) => {
  if(!running || gameOver) return;
  const k = ev.key.toUpperCase();
  if(!/^[A-Z]$/.test(k)) return;

  // sort by y descending to prioritize bottom-most
  const prioritized = objects.slice().sort((a,b)=> b.y - a.y);

  let hit=false;
  for(const b of prioritized){
    const expected = b.text[b.progress];
    if(expected === k){
      // find index in original objects
      const idx = objects.indexOf(b);
      if(idx === -1) { hit=true; break; } // safety
      // apply progress
      objects[idx].progress++;
      hit = true;
      // if completed -> pop effect & remove
      if(objects[idx].progress >= objects[idx].text.length){
        playPop();
        objects.splice(idx,1);
        // increment score and maybe level
        score++;
        if(score >= nextLevelScore){
          levelUp();
        }
        updateHUD();
      } else {
        // partial typed, play small tick
        playSmallClick();
      }
      break; // only first matching bubble reacts
    }
  }

  if(!hit){
    // wrong key: lose score (not below 0), show flash and red border
    score = Math.max(0, score - 1);
    flashTimer = 8; // ~8 frames flash (~130ms at 60fps)
    triggerBorderFlash();
    updateHUD();
  }
});

// border flash: add CSS class briefly
function triggerBorderFlash(){
  if(borderFlashTimer > 0) return; // already flashing
  canvas.classList.add('canvas-redflash');
  borderFlashTimer = 180; // ms
  setTimeout(()=>{ canvas.classList.remove('canvas-redflash'); borderFlashTimer = 0; }, borderFlashTimer);
}

// pop sound: use audio file if available, otherwise WebAudio fallback
function playPop(){
  if(popAudio && popAudio.readyState > 1){
    try { popAudio.currentTime = 0; popAudio.play(); return; } catch(e){}
  }
  // fallback beep
  playBeep(900, 0.12, 'sine');
}
function playSmallClick(){
  playBeep(1200, 0.06, 'square');
}
function playGameOverSound(){
  if(gameOverAudio && gameOverAudio.readyState > 1){
    try { gameOverAudio.currentTime = 0; gameOverAudio.play(); return; } catch(e){}
  }
  playBeep(220, 0.35, 'sine');
}

// level up behaviour
function levelUp(){
  level++;
  nextLevelScore += 15;
  // increase speed lightly, cap
  speed = Math.min(2.6, speed + 0.08);
  // small celebration: set a short overlay text by drawing directly each frame for a short time
  // We'll reuse flashTimer negative value for showing "LEVEL UP" frames (special)
  showLevelUpFrames = 60;
}

// update HUD + progress bar
function updateHUD(){
  scoreEl.textContent = `Punkte: ${score} | Level: ${level}`;
  const progress = (score % 15) / 15;
  progressBar.style.width = `${Math.round(progress*100)}%`;
}

// Game Over
function triggerGameOver(){
  gameOver = true;
  running = false;
  // show overlay DOM (full red) with restart
  finalText.textContent = `Deine Punkte: ${score}`;
  overlay.style.display = 'flex';
  playGameOverSound();
}

// restart logic
function restartGame(){
  overlay.style.display = 'none';
  resetState();
  startGame();
}

// reset everything
function resetState(){
  objects = [];
  score = 0;
  level = 1;
  nextLevelScore = 15;
  speed = 1;
  gameOver = false;
  flashTimer = 0;
  updateHUD();
  ctx.clearRect(0,0,canvas.width,canvas.height);
}

// start game
function startGame(){
  startScreen.style.display = 'none';
  canvas.style.display = 'block';
  hud.style.visibility = 'visible';
  hint.style.display = 'block';
  running = true;
  resetState();
  // spawn a couple early bubbles for friendlier start
  setTimeout(()=>createBubble(),120);
  setTimeout(()=>createBubble(),420);
  requestAnimationFrame(update);
}

// mouse click to restart (overlay button)
restartBtn.addEventListener('click', ()=> restartGame());
// play button
playBtn.addEventListener('click', ()=> startGame());

// canvas size responsive? we use fixed for now — ensure CSS shows it correctly
updateHUD();
