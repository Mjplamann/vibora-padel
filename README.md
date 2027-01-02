# Víbora Padel

A first-person padel **training simulator** for a Mac plugged into a TV. A webcam watches you; you see
the court through your own eyes, VR style: your forearms, hands and racket are in front of you and
follow your real arms. Step sideways or toward/away from the TV to move on court (amplified). The ball
is a real physics simulation: drag and Magnus lift, spin, grip–slip bounces on turf, lively glass,
dead wire mesh, net cord trickles and *por tres* exits.

It runs on an Apple-silicon MacBook in Chrome or Safari, and installs as a Mac app with its own Dock
icon that works offline. On an **iPhone or iPad** it plays with swipes instead of the camera
([swipe mode](#play-on-iphone-or-ipad-swipe-mode)). No account, no upload: pose tracking runs on the Mac with MediaPipe and nothing
leaves the device (MediaPipe's built-in usage logging to Google is blocked locally by
`src/app/privacy.js`, and the offline cache only ever stores the app's own files).

- **13 drills** with a ball machine (drives, walls, volleys, bandeja, víbora, smash, lob, chiquita,
  serve, return, live mix), scored with real padel rules
- **Rally with Coach** (an AI coach that plays drives, lobs, chiquitas and balls off the glass)
- **2 v 2 Match** with an AI partner, real serves, golden point and tie-break
- **Timing-based hitting** (Club and Rookie): swing on time and you hit it. Swing speed sets the pace
  (measured against your own swings, with power pips on screen), early / late sets the direction, the
  swing path sets topspin or slice, and the ball flies with full physics. The timing learns your own
  moment. Pro keeps true racket-on-ball contact.
- **The ball is easy to see**: true size with a glow, a shadow and a drop-line to the floor, a view
  that keeps the contact point in the picture, and an **approach circle** that closes on the ball at
  the moment to swing (green = a swing now is a clean hit). A clean HUD keeps text off the court.
- **A reason for every miss**, on screen and by voice ("Swing was 0.3 s late", "No swing detected —
  swing a bit faster", "Racket was 50 cm below the ball"), and **Copy diagnostics** to send a session's
  numbers
- Balls off the back glass: a **rear-view mirror** shows them while your view stays on the net, with a
  "Let it come off the glass… now!" cue and an optional learning slow motion
- Per-shot feedback: stroke, km/h, rpm (topspin / slice), net clearance, sweet spot, timing and spacing
- **VITURE glasses mode** (experimental): true-scale view, compact HUD, head tracking from the glasses
  in Chrome, optional 3D side-by-side
- **Instant replay** (R) in slow motion from the broadcast camera, with your tracked racket path
- **You have a body**: on a TV, your full-body shadow falls on the court in front of you as you step
  and swing. With the VITURE glasses' head tracking you can look down at your torso, legs and shoes
  stepping with you (upper body from the camera, so standing close to the TV works; split-steps as
  the ball is struck). The replays show your whole body.
- **Lifelike players**: skinned athletes with varied kits, skin tones and hair, real padel strokes,
  split-steps, planted-foot footwork, celebrations and partner high fives; the instant replay shows you too
- **Stand close or far**: close (1.3–2.2 m, head, shoulders and arms in the picture: a small room works)
  or full body (2.2–3.5 m); the tracker switches by itself
- **Smooth swings**: the racket you see is drawn at the screen's refresh rate between camera frames,
  steady at rest, with a faint motion trail on fast swings and a follow-through that carries on
- **Three venues**: the indoor club at night, **Costa Sunset Courts** (outdoor, golden-hour sun with
  long shadows, palms and the sea) and the **Arena Central** stadium (3,300 spectators who applaud, ooh,
  groan, roar on a *por tres* and start waves, LED boards, umpire chair, ball kids)
- **Sound of the game**: a modelled padel *pock* (sweet spot vs frame), glass thunks tuned to each
  panel, mesh rattle, swing whoosh, venue acoustics, a chair umpire calling the score in Spanish or
  English, and your partner's *¡Mía!* / *¡Tuya!* / *¡Pared!*
- **Circuito Víbora career**: eight tournaments from the Club Open to the Pro Tour Finals (1–3 knockout
  matches each) against named AI pairs whose personalities change how they play — the lobber, the big
  hitter, the wall master, the net rusher, the chiquita artist, the all-rounder — at the three venues.
  Pick your partner (each has a personality and calls the ball). Matches save after every point and
  resume exactly where you left them.
- **Arcade**: 60–90 s scored challenges with combos (×2…×5), *Perfect timing!* bonuses and local
  leaderboards against the circuit's players — **Por Tres Party**, **Glass Breaker** (glowing targets on
  the far glass: bounce first, then shatter them), **Rally Marathon** (three lives, the coach speeds up),
  **Volley Wall** — and a **Daily Challenge** with a twist, the same for everyone on that date.
- **Progression**: XP and levels, trophies, 24 achievements, five rackets with real trade-offs (power,
  control, sweet-spot size, spin — the racket changes the impact physics and the timing hits) and six
  outfits to unlock; a workout recap (active minutes, swings, kcal) and a daily streak.
- **Automatic slow-motion replays** of the great moments (por tres, winners, 15-shot rallies, streaks of
  perfect timing, a shattered target) from broadcast angles — any key or a raised racket skips them.
- Voice coach (English / Spanish), spatial sound, hand-cursor menus usable from 3 m away

### What's new

- **Checked against published padel measurements** (`tests/sources.test.mjs`). Ball size and mass
  (FIP), court and net (FIP), the floor's rebound (UNE 147301 / NIDE: at least 80% of the hard-floor
  rebound), the racket's rebound and face friction (Tennis Warehouse University's padel racket
  power and spin studies: effective mass 0.29 kg, clamped rebound 0.66, face friction 0.18 to
  0.50), smash pace (radar studies: 105 to 156 km/h by level) and top running speed (25 km/h).
  Every constant already sat inside its published range, so none was changed; the checks now keep
  them there.
- **More captured motion.** Four more playing styles from the unused hit clips (eight in all), and
  between points a standing player goes through captured idles and warm-ups instead of holding a
  pose. 74 clips of the two packs are now in use.
- **Joy-Con and camera are one racket, and the camera is required.** The Joy-Con says how the
  racket is turned and how hard it is swung; the camera says where your racket hand is. Play waits
  until the camera sees your head, shoulders and racket arm (stand about 2 m back; a TV as the
  screen suits this). The racket on screen is then where your hand is, and a swing is judged at the
  height it was really made at: under or over the ball by more than the level's reach is a miss
  that says "below" or "above", a smaller gap a worse contact. Pro plays the whole measured gap,
  Club 60% of it, Rookie none. The hand's sideways position counts for half (it crosses the body
  faster than a camera frame can follow) and its depth toward the camera not at all.
  `?body=0` plays without the camera.
- **How hard you swing is how fast the ball goes.** A Joy-Con turns on the wrist far more freely
  than a racket, and the game used to take how fast it turned for how hard it was swung: a flick of
  the wrist drove the ball at 80 to 130 km/h. The head's speed now comes from how fast the hand
  itself travels (the pull along the arc over the turning rate), so a flick is a soft ball
  (25 to 50 km/h) and an arm swing a firm one (50 to 120 km/h). `?pace=1.2` trims it for your arm.
- **The face sets the launch.** The tilt of the face is read against gravity, which does not drift,
  and is no longer learned away after a few swings: open the face and the ball keeps going up. The
  racket view shows the last stroke: SWING 38 · BALL 55 km/h · UP 12°.
- **Looking down in first person shows the court.** With a racket in the hand the body drawn below
  your eyes is a guess, and it filled the view when you looked down to serve. It is now a light
  veil (`?fpbody=0` hides it, `?fpbody=1` makes it solid again).
- **You choose forehand or backhand.** With a Joy-Con (and the camera), the side you set up on is
  the side played: the racket taken back across your body, a step that leaves the ball on your
  other side, or your shoulders turned to it. Before, the game picked the nearer side by itself and
  a drill's suggested side could not be changed at all.
- **Shoulders aim, a jump jumps.** With the camera on, shoulders turned further than your usual
  turn send the ball that way, and a real jump lifts your player and your view.
- **Racket view.** A large picture of the racket as you hold the Joy-Con (bottom right), with a
  target showing where the strings point and the same in words: FACE OPEN 14°, AIM LEFT 8°.
  `?rhud=0` hides it.
- **The camera that follows you is the Mac's, never the glasses'.** Press USE THE NEXT CAMERA to
  change it; the choice is remembered.
- **Joy-Con racket: the camera that follows you comes on by itself.** Connecting a Joy-Con used to
  close the set-up card a second later, taking the camera and glasses buttons with it. The card now
  stays until you press START PLAYING or any Joy-Con button, and with one Joy-Con the camera that
  moves you by where you stand starts on its own (press CAMERA ON to turn it off; `?body=0` keeps
  it off).
- **Captured running.** An athlete on the move now runs, backpedals and shuffles like the captured
  players: 27 movement loops from both packs (forward at three paces, back, sideways, diagonals),
  picked by the direction of travel and played by distance covered, with the planted foot pinned to
  the floor where it landed. Arms pump, the body leans into the run, a heel kicks up behind. Below a
  walk the game's own foot-planting still makes the small adjusting steps. `?strokes=authored`
  turns all captured motion off.
- **Captured legs.** Through a captured swing or reaction the legs are now the captured player's
  own: the step into the ball, the lunge, the wide low stance of a cut backhand, the scissor
  kick of a smash with both feet off the ground. The game's foot-planting takes over again from
  wherever the swing leaves the feet, and a foot in the air no longer jumps when its stance
  changes mid-step.
- **Every athlete has their own swing, and reacts to the point.** The captured strokes now come
  in four playing styles (24 captured swings from both packs): each athlete swings one captured
  player's forehand, backhand, volleys and overheads, so the four people on court no longer move
  alike. After a point, players react with captured celebrations and frustrations (17 clips),
  a different one each time. 38 of the purchased clips are in use.
- **Photographed floors.** The club hall's concrete and the sunset terrace's paving are now real
  photographed surfaces (Poly Haven, CC0: colour, normal and roughness), loaded over the
  procedural ones so nothing waits on them. `?photo=0` shows the old surfaces.
- **Motion-captured strokes.** Forehand, backhand, both volleys, bandeja, víbora, smash, lob and
  chiquita are now real swings: the racket's path, the shoulder and hip turn, the knee bend, the
  lean, the free arm and the step into the ball come from motion capture of tennis players
  (Motion Cast's Tennisman and Tenniswoman packs, bought for this game), re-timed to each stroke's contact and
  carried onto the padel racket's shorter reach. The hips travel over the stance and the feet
  follow, so players step into the ball. The serve stays hand-made (a padel serve is underhand).
  Only the derived stroke keys are in this repository (`src/render/animation/strokesMocap.js`);
  the purchased clips are not. `?strokes=authored` brings the old strokes back for comparison.
- **Glasses and a Joy-Con together.** The racket page (`?joycon=1`) now has **PLAY IN VITURE
  GLASSES**: glasses mode on, the court through your own eyes, and the glasses' head tracking
  asked for (Chrome or Edge), plus a **3D** switch for side-by-side. The Joy-Con's thumb stick
  pressed in re-centres the view, the racket and where you stand in one go. The camera that moves
  you comes back by itself on the next visit, so one link brings the whole setup up
  (`?joycon=1&glasses=1`). The Beast and Phantom Beast are known devices (0x1201, 0x1211, 0x1221
  in VITURE's SDK hardware table).
- **The racket meets the ball.** A tracked racket used to follow your arm only, so the strings
  could be half a metre or more from the ball when it was struck. From the swing, the strings are
  now drawn onto the contact within a frame, stay through it and let go into your own
  follow-through; a ball past your stretch is met with the arm and the racket in one line.
- **The hit in your hand.** The Joy-Con's rumble is the strike: a clean ball is a short bright
  crack with a small ring after it, harder with pace; a ball off the frame is a dull, longer buzz.
- **Real swing physics (Joy-Con).** With a Joy-Con as the racket the ball now leaves the
  strings by the swing, not by a preset shot: the racket head's speed (how fast the stick
  turns), its path and the way the face points go through the racket impact model, so a faster
  swing is a faster and flatter ball, a slow one arcs, swinging earlier or later than you
  usually do sends it across or down the line, an opener face lifts it, brushing up rolls
  topspin on and cutting under it slices. A stick has no court to aim at, so each swing is
  read against your own usual swing on that side, which is calibrated as a sound stroke that
  lands in. Rookie brings every ball back into the court, Club most of the way, Pro hardly at
  all. The shot card says what the racket did ("Racket 52 km/h · turned left 14° · face open
  6°"). `&real=0..1` sets how much of the ball is the swing's own. Swipe and phone play are
  unchanged.
- **Glasses, the Mac's camera and a Joy-Con together.** On the racket page (`?joycon=1`) click
  *Move by where I stand (camera)*: the camera follows your head and shoulders and a step left,
  right, forward or back moves you, while the Joy-Con stays the racket. Because the racket is no
  longer the camera's job it works right next to the Mac (0.6 m and up), for a player held
  there by a glasses cable. Press the Joy-Con's thumb stick in to make where you stand the
  centre. The camera game's own set-up also accepts 0.6 to 1.3 m now (it says that wide swings
  leave the picture that close). The lens itself cannot be widened from a web page: newer
  MacBooks have a 0.5x setting in the menu bar's camera menu, and an iPhone can be the camera.
- **Anatomy.** Legs no longer stretch behind a running player: feet stay within a leg's reach
  at any speed and after a jump in position. The tracked racket arm is rebuilt from the racket
  with a straight wrist and the elbow where an arm would have it.
- **Sharper picture.** On a display with one device pixel per CSS pixel (AR glasses, an
  external monitor) the game now renders above the display's resolution and scales down, on
  Ultra and on Apple GPUs at High, and every tier ends with a contrast-adaptive sharpening pass.
- **The arm follows the Joy-Con.** The Joy-Con is now tracked all the time, not only when it is
  swung: raise it, lower it or turn it and the racket arm on screen does the same (behind view
  and first person). The path of a swing aims the ball: mostly forward is straight, pulled across
  goes that way. The thumb stick moves you (it walks between balls and shifts your stance when a
  ball is coming); press it in while pointing at the screen to re-centre. A second Joy-Con in the
  other hand adds its thumb stick for moving. A Joy-Con senses how it turns, not where it is in
  the room, so your position comes from the stick, not from walking. If up and down or left and
  right show reversed, add `&jcup=-1` or `&jcside=-1` to the address.
- **Joy-Con racket.** On the same `?pad=1` page (or `?joycon=1`), in Chrome or Edge, click
  *Connect a Joy-Con*: a Switch Joy-Con paired to the Mac over Bluetooth is the racket. Its
  gyroscope gives the swing, any button serves, plus or minus pauses, and it rumbles when you meet
  the ball. The grip does not matter: the handle and "up" are worked out from the swing itself.
- **Phone racket.** Open the game on the Mac with `?pad=1`, scan the QR code with your phone and
  swing the phone like a racket: its gyroscope gives the swing's moment, power, lift and aim, and
  the phone buzzes when you meet the ball (Android vibrates; iPhone gets a speaker thump and, where
  Safari allows it, a tick). The two devices pair over WebRTC through PeerJS's public broker.
- **The stands have faces.** The far crowd's heads no longer go black under the arena lights
  (they read as dark balls with a lit cap); faces catch the light and shoulders slope into the neck.
- **Palms without the shimmer.** Fewer, broader leaflets: the crowns read as plumes at a distance
  and cost half the triangles.
- **Swipes steer as much as swings.** iPhone swipe direction now places the ball as strongly as a
  Club swing (aim weight 0.35 -> 0.5).
- **Real people at the court.** The people on the club's benches, the stadium's umpire and ball
  kids and the terrace at the beach are the same realistic athletes as the players (seated or
  standing, breathing, clapping), and their heads follow the ball. High and Ultra quality; the
  far stands stay an impostor crowd.
- **Your swing steers the ball.** On Club the direction of your swing now places the ball more
  than your timing does (about 3.5 m of a deep ball instead of 1.4 m); Rookie a little more than before.
- **Streaks.** Every stroke after the first rings a note higher up a scale; every fifth is a
  milestone and your best ever streak is kept to beat. A miss or a lost rally breaks the line.
- **The carpet looks like a padel court.** The turf's tufts no longer line up in rows, so the light
  streaks that ran down the court are gone: from standing height it is a fine, even grain.
- **The arena at night.** Broadcast floods flank the big screen at both ends, with halos in the haze
  and stronger light shafts; the stands sit darker and greyer so the lit court stands out.
- **Hits have weight.** A hit-stop holds the ball on the strings for 26–76 ms (longer for hard and
  perfectly timed strokes) and the view kick on full swings is stronger. Off with the system's
  *Reduce motion* setting.
- **Nothing covers the ball.** One slim bar at the top and one message line under it; nothing is drawn
  over the middle of the court while a ball is live. Settings → Ball & aids → *Screen text*: **Clean**
  (default) · **Standard** · **Coach**; **H** cycles them in play.
- **Timing tuned to you.** An approach circle closes on the ball and turns **green only while a swing
  would be a clean hit**. If you tend to swing early or late, the window follows your own moment
  (Settings → Play: *Timing tuned to you*, *Reset timing*). Early swings are held until the ball
  arrives and late ones still play it, slower and pulled cross-court / pushed down the line.
- **Swing harder, hit harder.** Swing speed is measured against your own swings: a gentle swing sends
  a drive at about 45 km/h, a full one up to 115 km/h (smashes 70–150), shown as five power pips.
- **New lighting and materials.** Each venue is lit by a real HDR panorama (CC0, Poly Haven) with its
  own tone mapping; deeper-blue turf with real fibre pile (the horizontal bands on the turf are gone),
  clearer glass with true reflections, powder-coated steel, SMAA anti-aliasing on High / Ultra, and
  more life around the court (racket bags and a ball cart at the club, terrace parasols at Sunset,
  a hanging video cube and roof light banks in the stadium).
- **Realistic players.** Opponents, coach, partner, your replay body and your own first-person
  forearms and hands are realistic athletes baked from MakeHuman's CC0 assets — men and women with
  real faces, hair, kit and shoes — loaded in the background (the old mannequins show for a moment on
  a slow connection, and stay if the files can't load).
- **iPhone and iPad: swipe mode.** No camera needed — swipe to swing (see
  [Play on iPhone or iPad](#play-on-iphone-or-ipad-swipe-mode)). It is on by default on touch screens;
  the Mac keeps the camera.

Earlier:

- **Close mode for small rooms.** Stand 1.3–2.2 m from the camera with only your head, shoulders and
  arms in the picture. Overheads (bandeja, víbora, smash, serve) still register when your hand goes
  above the top of the picture: the tracker rebuilds the arm from the shoulder and elbow. If it keeps
  happening, a hint tells you to step back or tilt the camera up.
- **The camera's tilt is learned.** A MacBook lid tilted back (or a camera aimed up or down) no longer
  skews your height and steps. The play-area calibration step measures the tilt and the camera height
  and shows them. You can also set the tilt by hand in Settings → Movement & view → *Camera tilt*.
- **Smooth swings, and the racket stays on screen.** The racket is drawn at the screen's refresh rate
  and holds steady at rest (a noisy webcam picture still makes it shimmer a little). In the last
  0.4 s before a contact, a faint cyan **racket ghost** marks where your racket will meet the ball.
  For low balls the view dips slightly so your racket is in the picture as it comes through. Turn the
  ghost off in Settings → Ball & aids. Forearms close to your eyes are cut off cleanly instead of
  fading into a see-through disc.
- **Three venues**: the club at night, Costa Sunset Courts and the Arena Central stadium. On a TV, a
  light behind you casts your **full-body shadow forward onto the court**, so you can see yourself move.
- **The career adapts to you.** Opponents get stronger as you win and ease off as you lose, within each
  event's range. The event card shows the current level (*Rivals: Club−*). If you are stuck, the next
  event opens after three tries, and a lost tournament still earns XP.
- **Arcade**: in *Glass Breaker* the brightest target is your aim. A drive hit on time flies at it; early
  pulls the ball cross-court and late sends it down the line. Targets start big and shrink as your combo
  grows.
- **Fewer, better replays.** In matches you get at most one automatic replay per game, only for points
  you won (a winner, a smash, a *por tres*, a rally of 20+ shots), and never within 45 s of the last
  one. In rally mode they are at least 2 minutes apart. The first replay shows where to turn them off.
- **First hits are guided.** Until your first five hits, the HUD tells you when to swing: as the circle
  closes on the ball and turns green.
- **Spacing feedback** on the shot card (*stretched 25 cm, step closer*; *cramped, give it room*), a
  clearer *Volley too soft — punch forward* miss reason, and a workout recap that counts one swing per
  stroke.

---

## Play

### **[mjplamann.github.io/vibora-padel](https://mjplamann.github.io/vibora-padel/)**

Open the link in **Google Chrome** (recommended) or **Safari** on your Mac, then install it so it opens
like any other app:

| Browser | Install as an app |
|---|---|
| **Chrome** | Click the **install icon** at the right end of the address bar (a screen with a down arrow), or **⋮ → Cast, save and share → Install page as app**, or the **Install Víbora** button on the title screen. |
| **Safari** (macOS Sonoma 14 or later) | **File → Add to Dock**. |

From then on open **Víbora** from the Dock, Launchpad or Spotlight (⌘ Space, "Víbora"). It runs in its
own window without browser bars; press **F** (or ⌃⌘F) for full screen. While it is full screen, a short
**Esc** still pauses / goes back in the game; hold **Esc** to leave full screen.

- **Works offline.** The first launch (online) saves everything the app needs, about 31 MB: the 3D
  engine, the pose-tracking runtime and model, the players, lighting panoramas, hands, fonts. After that it starts and plays with no
  internet connection, camera tracking included. Optional extras (the *lite* / *heavy* pose models) are
  saved the first time you use them.
- **Updates** arrive by themselves. When a new version is published, a small **Update ready — Restart**
  notice appears in the menus (never during play); click Restart, or just keep playing and the new
  version loads the next time you open the app.
- The first time, allow camera access. Your settings, calibration and personal bests are kept on this
  Mac.
- No camera to hand? Choose **Play with mouse** on the title screen.

## Play on iPhone or iPad (swipe mode)

Open **[mjplamann.github.io/vibora-padel](https://mjplamann.github.io/vibora-padel/)** in **Safari**,
then install it: tap **Share** (the square with an arrow) → **Add to Home Screen** → **Add**. Open
**Víbora** from the Home Screen: it runs full screen and works offline after the first launch.

Swipe mode is on by default on iPhone and iPad (any other device: add `?input=swipe`; `?input=camera`
goes back to the camera). The first time, a three-step tutorial shows the swipes.

- **Swipe when the circle closes** on the ball. Swiping early or late moves the ball cross-court or
  down the line.
- **Faster = harder.** A gentle swipe places the ball, a fast long flick hits it hard. Lean the swipe
  left or right to aim.
- **Up** brushes topspin; **down** slices, or on a high ball plays a bandeja / smash; a **curve** cuts
  (overhead: a víbora); a slow, steep, long swipe lobs.
- **Tap** to serve. **Two-finger tap** pauses. The button at the top right switches between the view
  **behind** your player and **first person**; the gear on the menus and the pause screen holds the
  swipe settings (view, an optional left-thumb **movement stick**, the tutorial, camera instead).
- Landscape gives the widest view; portrait works too (a hint suggests turning the phone, dismiss it
  with ✕).

Phones and tablets use a lighter graphics tier (lower resolution, one shadow light, no ambient
occlusion). Swipe mode never downloads the pose-tracking model or asks for the camera.

## Connect your Mac to the TV

1. **Cable.**
   - **MacBook Air** (M1–M4) has no HDMI port: use a **USB‑C to HDMI adapter or cable that supports
     4K at 60 Hz** (HDMI 2.0), for example Apple's **USB‑C Digital AV Multiport Adapter** with a
     High Speed HDMI cable, or a single USB‑C→HDMI 4K60 cable. Plug it into either USB‑C /
     Thunderbolt port.
   - **MacBook Pro** 14" / 16" (M1 Pro and later, including M4) has **HDMI built in**: a plain HDMI
     cable (Premium High Speed for 4K60) from the Mac's HDMI port to the TV.
2. **TV input.** Turn the TV on and pick that HDMI input with the remote (*Source* / *Input*).
3. **Displays.** On the Mac open **System Settings → Displays**:
   - simplest: select the TV and set **Use as → Mirror for Built-in Display**, or
   - better picture: **Use as → Main display** for the TV (the Mac's screen becomes the second display),
     then open Víbora on the TV.
   Keep *Resolution: Default for display* and *Refresh rate: 60 Hz*.
4. **Sound.** **System Settings → Sound → Output** → the TV (or Control Centre → Sound → the TV), so the
   ball, the glass and the voice coach come out of the TV speakers in sync with the picture.
5. **TV Game Mode.** Turn on the TV's **Game Mode** (often *Picture → Picture Mode → Game*, *Input
   settings* or "ALLM"; some TVs call it *PC mode*). It cuts the TV's processing delay from ~100 ms to
   ~20 ms, which you will feel when you swing. Run the latency test (calibration step 4) after changing
   it.
6. **Power.** Keep the Mac on its **charger**, and in **System Settings → Lock Screen** set *Turn display
   off on power adapter when inactive* to **Never** (or 30 minutes) so it doesn't sleep between drills.
   Closing the lid turns the built-in camera off; then use an iPhone or USB camera.

### Place the camera

Two ways to stand. **Close (1.3–2.2 m):** the camera only needs your head, shoulders and arms. Put it at
chest height (about 1.2–1.4 m: a MacBook on a shelf or a stack of books, screen upright) and stand an
arm's length or two away; the game boosts your movement so a smaller room still covers the court. For
overheads, your hand raised high above your head should still be in the picture. The calibration's
*Play area* step warns you if it isn't. Standing 1.7–2 m away, rather than
1.3 m, keeps it in frame. If the camera points up or down (a MacBook lid tilted back), calibration
measures the angle. Otherwise set it in Settings → Movement & view → *Camera tilt*.
**Full body (2.2–3.5 m):** head to ankles in the picture, about 3 × 3 m of floor. The tracker switches
between the two by itself (it watches whether your legs are really in view), and the calibration screen
shows which one it is using. Point the camera straight at you, just under, on top of or in front of the
TV.

- **MacBook built-in camera:** lid open, the Mac **under or in front of the TV at chest height** (on a
  stool, shelf or TV stand) with its screen facing you. Stand about 1.5–2 m away for close mode, or step
  back until your ankles are in frame for full body.
- **iPhone (Continuity Camera, best):** macOS 13+ / iOS 16+, same Apple ID, Wi‑Fi and Bluetooth on.
  **Mount the iPhone on the TV** (a MagSafe or clip mount) in landscape with the **rear camera facing
  you**, screen locked. It shows up as "iPhone Camera". In **Control Centre → Video Effects** turn
  **Center Stage off** (it zooms and pans, which the tracker reads as movement) and don't pick "Desk
  View".
- **USB webcam:** on top of the TV, centred.
- Even light on you; avoid a bright window behind you. Clothes that contrast with the wall help.

## Play with VITURE Beast glasses (experimental)

Plug VITURE XR glasses (Beast, Luma, Pro, One) into the Mac's USB‑C port and they become a display. In
**Settings → VITURE glasses** turn on **Glasses mode**: the view switches to true scale (33° × 50°:
things appear their real size), and the HUD becomes compact. In **Chrome or Edge**, **Connect glasses**
reads the glasses' motion sensor over WebHID: turn your head to look around the court, including back
to the glass, or look down at your own body and feet (on a TV the view can't look down that far, so
there you see your shadow on the court instead). Safari has no WebHID, so you get the true-scale view
without head tracking.

1. On the glasses use the standard, head-locked display: turn off their own 3DoF / anchored screen and
   **Smooth Follow**. Víbora turns the view itself.
2. **System Settings → Displays**: select the glasses, *Use as: Main display*, 1920 × 1200, 60 Hz.
3. The cable keeps the Mac next to you, so use an **iPhone as a wireless Continuity Camera** 2.5–3 m
   away at chest height (or a USB webcam on a long active cable).
4. Set dimming to maximum. Clear the play area: you will not see the furniture.
5. Face where you play, press **C** (or Home) to recentre. Every drill recentres by itself.
6. If left / right is reversed, run **Axis test** (turn left, look up, tilt left) or press *Flip left /
   right*.
7. **3D (experimental):** switch the glasses to 3D side-by-side (3840 × 1200) and set *3D* to Auto or
   On. The court then has real depth, with a small in-world HUD. Menus look split in 3D, so set up in 2D.

Head tracking is new and untested on real Beast hardware. If it misbehaves, use *Copy glasses
diagnostics* and send it.

- "No data from the glasses": unplug, replug and *Connect* again, and close VITURE's own apps, which can
  hold the device.
- The view slides back to centre by itself: the glasses are in Smooth Follow; turn it off.

Developer notes: `?glasses=1` (glasses mode for this visit), `?xrsim=1` (simulated glasses sweeping the
head ±25°; `?xrsim=legacy` for the older protocol), `?stereo=1`; `node dev/xr-shot.mjs` (stereo eye
order, layouts, head sweep); `node dev/xr-app-shot.mjs` (the real app with glasses).

## 1. What you need

| | |
|---|---|
| Computer | MacBook with Apple silicon (M1 or newer). Intel Macs work at lower quality. |
| Browser | Google Chrome (recommended) or Safari 17+ (macOS Sonoma for *Add to Dock*) |
| Display | Any TV, connected as above (MacBook Air: USB‑C → HDMI 4K60 adapter; MacBook Pro: HDMI port) |
| Camera | One of: **iPhone via Continuity Camera** (best), a USB webcam, or the MacBook's own camera (lid open, facing you) |
| Space | About 3 × 3 m clear floor in front of the TV |

## 2. Start playing

- **The app:** open Víbora from the Dock (see [Play](#play)), or the link in Chrome / Safari.
- **Locally:** `npm start`, then open <http://localhost:5173>. (Node 18+; there are no dependencies.
  Camera access needs `https://` or `localhost`.)

Press **Enter** (or click) on the title screen. The first click / key press also unlocks sound.
Allow camera access when the browser asks.

### Calibration (2 minutes, saved for next time)

1. **In frame** — the head and shoulders ticks (close mode) or all five (full body) turn on and the
   distance marker sits in the band for that mode: *Close* 1.3–2.2 m or *Full body* 2.2–3.5 m. The
   *Tracking* line says which mode the tracker is using.
2. **Your spot** — stand still in a ready position for 2 s. This becomes your home position on court.
3. **Profile** — racket hand and height (sets eye height, reach and your forehand side).
4. **Latency test** (optional, recommended; marked *recommended* in Safari, which doesn't report when
   the camera captured each frame) — swing your racket hand **down** on each of 6 flashes. The measured
   delay is used to rewind time when judging your hits.
5. **Play area** — take one step left, right, forward and back and watch the live readout (close mode
   asks for smaller steps, 20 cm, and shows the boosted movement gains). While you step, the game
   learns the camera's **tilt and height** from how your body moves in the picture and shows them
   (*Camera tilted ~9° up · corrected*). It also asks you to raise your racket hand high above your
   head, as for a smash: if it leaves the top of the picture, step back a little or tilt the camera up.

### Controls

| Action | How |
|---|---|
| Hit | Swing your real arm as the ball comes. Your hand is the racket grip; the face follows your palm (palm side = forehand face). On Club and Rookie a swing **on time** hits (swing as the circle closes on the ball and turns green); on Pro the racket must meet the ball. Swing harder for more pace. |
| Move on court | Step sideways (×2.6) and toward / away from the TV (×2.2). Toward the TV = toward the net. A living room only allows about ±0.6 m of steps, so the game moves your court spot for the big moves (a short ball at your feet, a lob over your head; in rally and match it follows padel tactics and keeps you at the net after a volley, lob or serve) and your own steps do the rest. If the camera loses your head or shoulders, the HUD tells you to step back (your legs may be out of the picture: close mode). |
| Menus | Raise a hand: a cursor appears; hover 1 s to click. Or arrows + Enter, or the mouse. On the title screen the hand works as soon as the camera is on (straight away if the browser already allows the camera). |
| Start a drill | "Start drill", or raise your racket hand above your head for a moment |
| Pause | Both hands above your head for 2 s (not while a ball is live), or Esc / P |
| Instant replay | R (or *Pause → Instant replay*, or *Watch replay* on the results). V changes the view. |
| Screen text | H during play cycles Clean / Standard / Coach (Settings → Ball & aids → *Screen text*) |
| Camera picture-in-picture / skeleton | C / K during play (off by default: the dot in the top bar shows tracking, and the picture appears by itself while the camera has lost you; with glasses head tracking, C recentres the view: Shift+C toggles the picture-in-picture) |
| Glasses: recentre view | C or Home while glasses head tracking runs (every drill also recentres) |
| Copy diagnostics | *Pause → Copy diagnostics*, *Settings → Copy diagnostics*, or **D** on the pause screen. Paste it into a message when you report a problem. |
| Full screen | F (or ⌃⌘F). In full screen a short Esc still pauses; hold Esc to leave full screen. Leaving full screen during play pauses the game. |
| No camera? | "Play with mouse": the mouse moves the racket; flick the mouse (or press Space) as the ball comes and a timed swing plays it; WASD moves (otherwise Rookie/Club walk you to the ball) |

### How strokes are read

| Stroke | Read when |
|---|---|
| Forehand / backhand | Groundstroke after the bounce, by the face you hit with (palm face = forehand) |
| Volley (fh / bh) | Contact before the bounce |
| Glass forehand / backhand | Contact after the ball came off the glass (*salida de pared*) |
| Bandeja | Overhead contact (above ~1.7 m for a 1.75 m player), controlled |
| Víbora | Overhead with a strong sideways cut and the face open |
| Smash | Overhead with racket speed > 17 m/s, steeply downward |
| Lob | Read from the ball that left the racket: apex above 4 m, or climbing more than 25° at 70 km/h or less (a fast flat ball is a drive whatever the swing; the racket path rising more than 35° only decides borderline cases) |
| Chiquita | Soft (< 8 m/s), low contact, ball dropped at the opponents' feet |
| Serve | Ball dropped, bounced, struck at or below the waist |

Ideal contact for groundstrokes: 0.25–0.75 m in front of your hips, 0.5–0.9 m to the side, 0.6–1.3 m
high. The shot card tells you if you were *early / late* and *cramped / stretched*.

The racket you see is drawn at the screen's refresh rate between camera frames and kept steady at rest;
a fast swing leaves a faint motion trail, and the follow-through carries on smoothly when the camera's
view of your wrist blurs. Hits are judged from the camera's own frames, not from this drawn racket.

## 3. Drills

| Drill | Skill | What you practise |
|---|---|---|
| Forehand Drive · *Derecha* | Groundstrokes | Deep cross-court drives; bonus for a flat, low net clearance |
| Backhand Drive · *Revés* | Groundstrokes | The same on the backhand side |
| Off the Back Glass · *Salida de pared* | Walls | Let a deep ball rebound off the back glass, then drive it deep |
| Corner Exit · *Doble pared* | Walls | The ball comes off both glasses in the corner (back, then side) |
| Net Volleys · *Voleas* | Net | Chest-high feeds alternating sides; punch them deep |
| Bandeja | Overheads | Defensive lobs; controlled overhead deep (pace above 85 km/h is penalised) |
| Víbora | Overheads | Cut overhead into the far side-glass corner |
| Smash Por Tres · *Remate por tres* | Overheads | Short lobs; smash so the ball bounces and exits over the back wall |
| Defensive Lob · *Globo* | Tactics | Opponents at the net: lob over them, deep, apex > 4.5 m |
| Chiquita | Tactics | Opponents at the net: soft, low ball at their feet |
| Serve · *Saque* | Serve | Drop, bounce, serve below the waist into the diagonal box |
| Return of Serve · *Resto* | Serve | The machine serves; return cross-court deep or lob |
| Live Ball Mix · *Bola viva* | Tactics | Random feeds from all of the above |

The glass drills are fed so the ball comes back off the glass to a comfortable contact: 0.6–1.3 m high
and at least 1 m out of the glass. A *"Let it come off the glass… now!"* cue tells you when to swing.

Every rep is judged by the referee with real padel rules (own glass is legal before the ball crosses;
the ball must bounce on the far side before touching a wall; touching your own wire mesh loses the
point; exits after the bounce are *por tres* / *por cuatro*). The machine never fires while your ball is
still in play: the next feed comes about a second after the ruling (the drill's interval is the
minimum). Stars and personal bests are saved in the browser.

## 3b. Career, Arcade and progress

The hub has five tiles: **Career**, **Arcade**, **Drills** (the training curriculum), **Rally** and
**Match** (free play: pick the opponent level, the venue and, for a match, its length), plus Trophies,
Settings, Recalibrate and Help.

| | |
|---|---|
| Career | 8 events: Club Open, Liga Social (club) · Torneo Atardecer, Regional Open, Copa Costa (sunset) · National Championship, Víbora Masters, Pro Tour Finals (stadium). Rookie → Club → Pro opponents; one set first to 2–6 games, golden point. Win an event to open the next, or play it three times (the card says *opened after 3 tries*). Losing a round ends the run (finalist / semifinalist trophies count, and every tournament played earns XP). Leaving a match saves it point by point. **Opponents adapt to your form**: each event has a range of rival strength. Points and matches you win move it up, losses move it down, and the event card shows the current level (*Rivals: Club−*, recommended player level). |
| Opponents | Lobber (high deep lobs, pushes you off the net) · Big hitter (flat 15 % faster drives and smashes, more errors) · Wall master (plays to your glass, rarely misses off its own) · Net rusher (follows attacking shots in, angled volleys) · Chiquita artist (soft dipping balls at your feet) · All-rounder. Each pair wears its own kit; players celebrate a won point and hang their heads after a lost one. The event intro shows each card and a tip. |
| Partner | Lucía (wall master), Nico (net rusher) or Pablo (lobber): plays the left side, covers the middle and calls the ball (*¡Mía!*, *¡Tuya!*, *¡Pared!*, *¡Vamos!*): a chip on the left of the picture, and spoken in Spanish by their own voice. |
| Umpire | In matches a chair umpire calls the score after every point (*Quince – nada*, *Iguales. Punto de oro*, *Juego, Víbora*; or in English), in the language set under Settings → Game & venue → *Umpire*. |
| Arcade | Combos: 3 good shots in a row ×2, 6 ×3, 10 ×4, 15 ×5; a miss resets it. Perfect timing (within 50 ms of the ideal moment, or a sweet-spot hit on time) adds 50 %. Leaderboards are kept on this Mac. |
| Rackets | Víbora Fang (teardrop, balanced) · Orbit Round (control, biggest sweet spot and a wider timing window, level 3) · Grit 3D Spin (rough face, spin, level 6) · Cobra Diamond (power, small sweet spot, more scatter; win the Regional Open) · Mamba Pro 18K (tour racket; win the National Championship). The racket changes both contact hits (Pro) and timing hits (pace, scatter, spin, timing tolerance). |
| Outfits | Six kits (Club navy, Court blue, Sunset coral, Optic, Tour white, Finals black): your sleeves, wristbands, shirt and shorts in first person, in your shadow and in replays. |
| Replays | Played only once the ball is dead (between points / reps), never mid-rally. Drills: at most one per 45 s (por tres, perfect-timing streaks). Arcade runs: one or two (por cuatro, a shattered target, a long rally). Matches: at most one per game and 45 s apart, only for a point you won (*por tres*, smash winner, winner, a rally of 20+ shots). Rally mode: at most one every 2 minutes. The first one shows a hint; turn them off in Settings → Game & venue → *Replays of great moments*. Not with the autopilot (`?autoreplay=1` forces them). |

### Venues

| Venue | What it is |
|---|---|
| **Víbora Padel Club** (indoor, night) | The training hall: LED fixtures, a lounge bar behind the far court, a dozen spectators, neighbouring courts. |
| **Costa Sunset Courts** (outdoor) | Golden hour: a physically based sky with a low sun casting long shadows (the glass and wire mesh too), palms, the sea with sun glitter, warm colour grade, dusty turf, sea breeze and birds. |
| **Arena Central** (stadium, *Víbora Tour Finals*) | A show court with ~3,300 spectators, animated LED boards (original graphics only), camera towers, an umpire chair, ball kids and benches; the crowd hushes for the serve, oohs off the glass, roars on a *por tres* and starts waves. Big-hall reverb. |

Free play and the arcade use the venue picked in the Match / Rally setup (or Settings → Game & venue);
career events have their own. The 3D court behind the menus shows the venue you are choosing.

### Sound

Every sound is synthesised: the racket *pock* (bright at the sweet spot, dull off the frame), the glass
thunk at each panel's resonance, mesh rattle, turf bounce, the swing whoosh (bigger for smashes), and the
venue's acoustics (club hall, open air, arena). The crowd reacts to the play (crowd volume in Settings →
Game & venue) and ducks under speech; one speech queue carries the voice coach, the umpire and the
players' calls, so nothing talks over anything else. *Voice coach: off* silences the coach only.

## 4. Settings

- **Assist** (Settings → Play):
  - **Pro** — real physics only: the racket must meet the ball within the 2 cm face margin, no aim
    help, no movement help.
  - **Club** (default) — **timing hitting** (below), outgoing direction blended 35 % toward the shot
    you were going for, half net-safety lift, and auto-positioning that takes you 75 % of the way to a
    good stance (your own steps do the rest).
  - **Rookie** — timing hitting with a wider window and any reach, 65 % blend, 90 % net safety, and
    auto-positioning all the way to the stance.
- **Hitting** (Settings → Play → *Hitting: Auto / Timing / Contact*). *Auto* follows the assist (Club and
  Rookie: timing, Pro: contact). With **timing**, a swing whose racket peak comes within the window
  around the ideal contact moment hits the ball where it really is at that moment: the swing speed sets
  the pace, early / late sets the direction (early pulls it cross-court, late pushes it down the line),
  the swing path sets topspin (brushing up) or slice (cutting down), and the ball then flies with the
  full physics. *Contact* needs the racket to meet the ball, as on Pro.

  | Assist | Clean hit | Held early swing | Late hit | Reach (racket to ball) | Swing speed to count |
  |---|---|---|---|---|---|
  | Club | −0.20 s … +0.22 s | down to −0.40 s | up to +0.30 s | 0.75 m | 4 m/s (volleys and chiquitas 2.4 m/s, serves 3 m/s), lower for a player whose camera measures slow swings (never below 1.7 m/s) |
  | Rookie | −0.32 s … +0.35 s | down to −0.60 s | up to +0.45 s | any | 3 m/s (volleys and chiquitas 1.8 m/s, serves 2.25 m/s), never below 1.6 m/s |

  The ideal contact (round 6) is **out in front of you**, about 0.55–0.7 m ahead of your hips, where
  you see the ball, not level with your hips (Pro keeps the hip-line contact). A **held early** swing
  strikes when the ball arrives and a **late** one still hits, both with less pace and quality (early
  pulls the ball cross-court, late pushes it down the line). A swing is read from your tracked racket
  hand's speed relative to your body, so walking does not count as a swing; a swing whose hand left the
  camera's picture is reconstructed when the hand comes back.
- **Personal timing** (Settings → Play): the game learns where *your* swings land relative to the ideal
  moment (the main cluster of your last 24 swings, clamped to ±0.35 s) and centres the clean window on
  it. Settings shows *Timing tuned to you: −0.14 s*; **Reset timing** forgets it (and your learned swing
  speeds), **Adapt timing to me** turns it off. It is stored in this browser per camera preset
  (`vibora.timing.v1`). Tuning never narrows the window: the held-early and late limits only widen, and
  the approach circle still closes at the true moment (its green part is where your swing is a clean
  hit with or without the tuning).
- **Swing power**: each swing's speed is scored 0–1 against your own recent swings of that kind
  (groundstroke, volley, overhead, serve), so a webcam that measures 2–9 m/s spans the same range as
  one that measures 6–16 m/s. That *effort* sets the pace from a wide range per shot (drive 45→115 km/h,
  glass return 40→100, volley 30→85, bandeja 45→85, víbora 55→100, smash 70→150, lob 40→70, chiquita
  25→45, serve 45→85) and the amount of topspin or slice. The message line shows it as five pips after
  the km/h (gold at full power).
- **Misses are explained.** Every ball you do not hit gets a reason on the message line at the top
  (once the ball has gone by) and from the voice coach: *Swing was 0.3 s early — wait until the circle
  closes on the ball*, *No swing detected — swing a bit faster*, *Racket was 50 cm below the ball*,
  *Ball was 30 cm out of reach — step left*, *Let it come off the glass first*, *Let the serve bounce* or
  *Lost you on camera*. The *Coach* screen-text layout adds a timing meter that shows how early or late
  each swing was. The results screen lists your misses by reason.
- **Ball & aids** (Settings → Ball & aids):
  - **Screen text** (**H** during play): *Clean* (default) — a slim top bar (tracking dot, mode, reps or
    score on the left; points, streak, clock on the right) and one message line under it: miss reasons,
    the last shot (stroke · km/h · power pips · *On time* / *Early 80 ms* / *Perfect*), coaching notes,
    achievements, toasts and point banners, one at a time (≤ 1.6 s each) and never while a ball is
    coming to you. *Standard* adds the last-shot card between points. *Coach* shows every card (shot
    card with coaching notes, timing meter, partner calls, the camera picture). In every layout nothing
    is drawn over the central play area (x 15–85 %, y 20–100 % of the screen) while a ball is live, and
    the floor zone labels hide and the zones dim.
  - **Camera picture**: off by default (C toggles it). A dot in the top bar shows that tracking sees
    you; the picture comes back by itself after 1 s of lost tracking and goes again 1.5 s after
    tracking returns.
  - **Ball visibility**: *Real*, *Enhanced* (default: the ball is drawn at its **true size within
    14 m**, so it shrinks with distance like a real ball, plus a soft glow of at least 0.85° so it is
    easy to find far away, a contact shadow and a drop-line to the floor) or *Max* (0.8° minimum).
  - **Approach circle**: in the last 0.8 s before the moment to swing, a circle around the ball closes
    on it at a constant speed and touches the ball's outline exactly at that moment. White while it
    closes, **green while a swing would be a clean hit** (the assist's window, already allowing for your
    personal timing), a brighter flash within ±60 ms. For a ball off the glass a marker shows the
    contact point.
  - **Learning slow motion** off the glass (*Rookie* = on for Rookie only, *On*, *Off*): the game slows
    to 0.7× around the glass rebound so you can read it.
  - **Timing tick** (*Rookie* = on for Rookie only, *On*, *Off*): a short tick 0.2 s before the circle
    closes (balls off the glass always tick, and get the *now!* cue).
  - **Racket ghost** (on by default): a faint cyan racket at the planned contact in the last 0.4 s
    before you hit, so you can see where the racket will meet the ball even while your real racket is
    still out of the picture.
  - **Landing marker** (predicted first bounce, Rookie/Club), **ideal contact ghost**, **ball halo**.
- **Copy diagnostics** (Pause, Settings, or D on the pause screen) copies a compact report of your
  setup (browser, display, camera, tracker, calibration, settings) and your last 40 swings (speed,
  timing error, distance to the ball, result) and the misses per drill. If the browser blocks the
  clipboard, a text box opens: select all, copy, and paste it into a message.
- **Movement gains** (sideways / forward), **field of view**, **gaze follows the ball**, **latency**.
  The default view is tuned for a TV: a 74° vertical field of view, the head pitched 14° down and the
  viewpoint 12 cm behind / 6 cm below your tracked eyes, so in a ready position the hand holding the
  racket and your other hand sit at the bottom of the picture (like a VR headset's wider view) while the
  far glass stays in frame. Your real body faces the TV, so the view only turns a little: it follows the
  ball gently (up to ±25°). When a ball goes past you to the back or side glass, a rear-view mirror at
  the top of the picture shows the rebound (Settings → Movement & view → *Balls behind you*: **Mirror**
  · **Turn the view**, a smooth head turn of up to 75° · **Fixed**). In the last 0.8 s before a contact
  the view frames the contact point (out in front of you) in the lower middle of the picture, and keeps a
  ball that is in front of you inside the picture on its way there (overheads: it never looks more than
  25° up). Forearms fade out where
  they would fill the picture (close to your eyes), the upper arm is only a short stub above the
  elbow, and the racket fades when it comes within ~35 cm of your eyes without the ball nearby. The
  racket is never drawn through the glass, and the game keeps you about 0.6 m off the back glass: a
  ball off the glass is played once it has come 1.2–2.8 m out of it (*salida de pared*).
- **Latency / predictive hitting** (on by default; Settings → Play → *Predictive hitting*): the camera
  sees your swing about 0.25 s late on a Mac and TV, so the racket you see completes your swing and
  meets the ball on screen; the pock, effects and ball leave the strings at that moment. The camera
  confirms the hit about 0.3 s later (the ball eases onto the exact lag-compensated path) or undoes it
  if you stopped short. Sounds and glass marks of a path that a late hit erases are held back and
  dropped. Scoring and the shot card use the confirmed hit only. Hits are rewound by the latency you
  set plus the measured camera pipeline delay, and the referee waits for that window before ruling.
  `?debug=1` lists contacts that came in too late.
- **Camera timing**: Chrome reports when each camera frame was captured; Safari doesn't, so the app
  subtracts a typical capture delay for your camera preset (MacBook 50 ms, iPhone 120 ms, USB 70 ms)
  and the calibration recommends the latency test.
- **Camera tilt** (Settings → Movement & view): *Auto* (learned in the calibration's play-area step) or a
  fixed angle for a camera that points up or down. A wrong tilt makes you taller or shorter on court and
  turns steps toward the TV into steps up or down.
- **Off-axis arm correction** (experimental, off): when you stand well to one side of the camera,
  rotates the tracked arms back toward the camera's axis. Leave it off unless your racket face looks
  turned when you step sideways.
- **VITURE glasses** (experimental): glasses mode, head tracking, 3D side-by-side, IPD, axis test and
  flips; see [Play with VITURE Beast glasses](#play-with-viture-beast-glasses-experimental).
- **Game & venue**: free-play venue (Club / Sunset / Stadium), umpire language (Español / English /
  off), crowd volume, partner callouts, automatic replays of great moments.
- Handedness, height, skin tone, racket colour, graphics quality (Ultra / High / Balanced), voice coach
  (English / Español / off) and volumes. Everything is saved in this browser.

## 5. Physics notes

All constants live in `src/config.js` (plus two documented local values in `src/physics/court.js`).

| Quantity | Value | Source / check |
|---|---|---|
| Court | 20 × 10 m, net 0.88 m centre / 0.92 m posts, service line 6.95 m, back glass 3 m + mesh to 4 m, stepped side walls (glass 3 m at 8–10 m, 2 m at 6–8 m) | FIP Rules of Padel |
| Ball | Ø 6.5 cm (r = 3.25 cm), 57 g, I = 0.55 m r² | FIP ball rules (6.35–6.77 cm, 56–59.4 g) |
| Drag | F = −½ ρ C<sub>d</sub> A \|v\| v, C<sub>d</sub> = 0.51, ρ = 1.2 kg/m³ | measured in free flight on new tennis balls: mean 0.507, range 0.453–0.567 (Cross & Lindsey). Check: 30 m/s → 25.3 m/s after 10 m |
| Magnus lift | F = ½ ρ C<sub>L</sub> A \|v\|² · (ω × v)/\|ω × v\|, C<sub>L</sub> = min(0.35, 1/(2 + v/(r ω⊥))) | Štěpánek (1988) lift fit for felt balls; topspin dips, slice floats |
| Spin decay | τ = 6 s | — |
| Integration | 960 Hz RK2 substeps, 240 Hz world ticks, swept collisions (no tunnelling at 60 m/s) | — |
| Bounces | Brody / Cross grip–slip model: normal impulse with speed-dependent restitution e = e₀ − k\|v<sub>n</sub>\|, tangential impulse rolls the ball (grip) or slides it with Coulomb friction (slip) | Brody (1984) "That's how the ball bounces"; Cross (2002) "Grip-slip behavior of a bouncing ball" |
| Turf | e₀ = 0.815, μ = 0.55; grip: e<sub>x</sub> = 0.1, normal force 4 mm ahead of the centre | 2.54 m drop → simulated 1.405 m. FIP balls rebound 1.35–1.45 m on a **hard floor**; 11 padel courts returned 92–98 % of the hard-floor rebound (Sanchis Almenara, UPV thesis 2015), so 1.24–1.42 m. Steeper bounces keep 0.41–0.56 of the forward speed and over-spin (Cross 2003, seven tennis and lab surfaces; inferred for padel turf) |
| Turf "crater" | a fast, oblique ball dents the sand-filled turf: the contact normal tilts back toward the incoming ball by 0.0004·\|v<sub>n</sub>\|²·\|v<sub>t</sub>\| degrees (≤ 15°); e still uses the true normal speed | compliant-surface model of Penner (2002) "The run of a golf ball". Check: a 140 km/h flat smash bouncing ~3 m past the net rebounds at ~43° and clears the 4 m back wall (*por tres*); 100 km/h smashes and drives stay in |
| Glass | e₀ = 0.835 − 0.0118·\|v<sub>n</sub>\|, μ = 0.22 | pressurised ball on a rigid surface: about 0.8 at 3 m/s, about 0.6 at 20 m/s (Dignall 2005). 10 m/s rebounds at 0.72 ×. μ is a guess: no published value for a felt ball on court glass was found |
| Wire mesh | e₀ = 0.42 with ±14° normal jitter and up to 18 % random loss | dead, unpredictable rebounds |
| Net | body absorbs 85 % (ball drops on the hitter's side); top band is a 2.5 cm cylinder → cord trickles | — |
| Racket | apparent COR 0.42 at the sweet spot, falling off toward the frame (min 0.18), face friction μ 0.45, off-centre twist | apparent-COR model (Brody, Cross & Lindsey, *The Physics and Technology of Tennis*, 2002). Check: 15 m/s ball × 15 m/s racket → 99 km/h |

Hits are **lag compensated**: each racket movement seen by the camera is swept against the ball as it
was `latency` seconds earlier (the ball history is rewound, the impact applied, and the flight
re-simulated to the present). Referee decisions wait for the same window so a late-detected hit never
contradicts a call. On top of that, **predictive hitting** (`src/game/swingPredict.js`) completes the
swing you have started so the racket you see meets the ball you see: the strike is shown at once with
the same impact physics, then confirmed (or undone) by the lag-compensated detector.

## 6. Troubleshooting

| Problem | Fix |
|---|---|
| "macOS is blocking the camera" | *System Settings → Privacy & Security → Camera* → enable Chrome/Safari, then quit the browser (⌘Q) and reopen. |
| "Camera permission was denied" | Click the camera icon in the address bar → Allow, reload. |
| iPhone not in the camera list | Same Apple ID on both, Wi‑Fi + Bluetooth on, iPhone locked, landscape and still, near the Mac. Press "Try again". |
| "Camera is busy" | Quit FaceTime, Zoom, Teams, Photo Booth or other tabs using the camera. |
| Hits feel late or early | Turn on the TV's Game Mode, then redo the latency test (Settings → Recalibrate). Swing as the circle closes on the ball, not when it first turns up; the message line tells you how early or late each swing was (*Early 120 ms*). After a few swings the timing tunes itself to you (Settings → Play → *Your timing*); *Reset timing* after you change the TV, the latency or your setup. |
| Text covers the ball | Settings → Ball & aids → *Screen text: Clean* (or press **H** during play): one line at the top, nothing over the court while the ball is live. |
| You swing but never hit | Check the miss reason on the message line at the top. *No swing detected*: swing a little faster and fuller. *Too far / below*: take a step (or use Rookie, which reaches any ball). Use *Copy diagnostics* and send it if it keeps happening. |
| The 3D view goes black when you turn sideways (HUD still visible) | Fixed in this version: bad tracking data can no longer reach the 3D view. If it ever happens, open `?debug=1` and copy the *safety* line (or *Copy diagnostics*) into a bug report. |
| You move when standing still | Turn off Center Stage; keep your head and shoulders (close) or your whole body (full) in frame; recalibrate your spot. |
| The room is too small to stand 2.5 m back | Stand 1.3–2.2 m from the camera with it at chest height (close mode): only your head, shoulders and arms need to be in the picture, and your steps are amplified a little more. The calibration's *Tracking* line says *Close · upper body*. |
| "Head out of view" during play | You are too close for the camera's height: step back a little, or raise the camera to chest height. |
| Racket jitters | More light on you; contrasting clothes; keep the camera still. |
| Low frame rate | Settings → Graphics quality → Balanced. Close other tabs. Use Chrome. |
| No sound / voice | Click or press a key once (browsers only start audio after a user gesture). Check the volume sliders. |
| Nothing works without a camera | Use "Play with mouse" on the title screen, or open `?fallback=1`. |
| No install icon in Chrome | It appears once the page has loaded fully over `https://` (not in a Guest or Incognito window). Use *⋮ → Cast, save and share → Install page as app*. If Víbora is already installed, Chrome offers *Open in Víbora* instead. |
| No *Add to Dock* in Safari | It needs macOS Sonoma 14 or later. |
| The TV shows nothing / wrong size | Check the TV input; in *System Settings → Displays* pick the TV and *Default for display*; try another USB‑C port or a 4K60-rated adapter. |
| The app looks out of date | Click *Restart* on the *Update ready* notice, or quit the app (⌘Q) and open it again. |
| Remove the app | Chrome: in the app window *⋮ → Uninstall Víbora*. Safari: drag Víbora out of the Dock and delete it from *~/Applications*. |

## 7. Developer notes

```
npm start          # static server on http://localhost:5173
npm test           # 646 unit / end-to-end tests (node --test), deterministic
npm run smoke      # headless Chromium (SwiftShader) smoke test + screenshots in tools/out/smoke-*.png
node tools/precache.mjs [--write]   # check / regenerate the service worker's precache list in sw.js
node tools/icons.mjs                # regenerate icons/*.svg and every PNG size (headless Chromium)
```

The smoke test runs the real app six ways: `?autopilot=1&drill=fh-drive&speed=3` for 60 s of sim time
(no console errors or failed requests, ≥ 8 player hits, ≥ 50 % in court, instant replay, results), the
same drill with a realistic Mac pipeline (`&aplatency=0.11&apdelivery=0.15`: same hit rate, no contact
rejected as late),
`?fallback=1` with Space auto-swings (≥ 80 % in court), the camera path with Chromium's fake camera and a synthetic person
driving the calibration (and no external network requests), a browser with no camera at all (readable
error + mouse option), the site served from a `/vibora-padel/` sub-path like GitHub Pages, and the
installable app from that sub-path in a real Chrome profile: the manifest parses and Chrome reports no
installability errors (DevTools Protocol `Page.getAppManifest` / `Page.getInstallabilityErrors`), the
service worker precaches the app, then **offline** a relaunch boots with zero errors and a drill runs
and the camera path loads the pose model, and finally a new service-worker version shows *Update ready*
and *Restart* activates it (`--only=pwa` runs just that part). It ends with the black-screen check
(`tools/blackscreen.mjs`: a degenerate mesh in view and the autopilot turning side-on to ±95° with
hidden arms, label swaps and NaN / Infinity landmarks never black out the picture; `--only=blackscreen`)
and the glasses checks (`dev/xr-shot.mjs`, `dev/xr-app-shot.mjs`: stereo eye order, a simulated head
sweep driving the camera, the real app in 3D side-by-side; `--only=xr`). Round 4 adds close mode
(`--only=close`: the human-like autopilot 1.7 m from a chest-height camera with its legs out of the
picture plays the drill on the upper-body tracker), a stadium match (`--only=match`: four skinned
players, the crowd venue), a close-mode calibration with a synthetic person at 1.7 m in the camera
stage, and a first-person-body check in the autopilot stage. Round 6 adds `--only=user1`: the autopilot
fitted to a real MacBook Air session (`?approfile=user1&apclose=1&aplatency=0.142`, Rookie) plays the
forehand drill with no HUD block in the central play region while the ball is live, power on every shot
and timing hitting in the diagnostics.
Software WebGL renders the full scene at only ~1–2 fps, so the smoke test freezes the simulation at
chosen moments (`__vibora.freezeOn('contact' | 'hit')`) to take its screenshots.

URL flags: `?autopilot=1` (a virtual player drives the real tracking pipeline through a synthetic
camera; also the title-screen demo), `?drill=<id>`, `?mode=rally|match&level=rookie|club|pro`,
`?fallback=1`, `?debug=1` (fps, draw calls, pose inference ms, latency, safety net, tracker guards),
`?quality=ultra|high|balanced`, `?assist=rookie|club|pro` (this visit only),
`?speed=N` (sim seconds per real second, for headless tests), `?fov=` / `?pitch=` / `?eyeback=` /
`?eyedown=` (view tuning), `?aplatency=` / `?apdelivery=` (the autopilot's display latency and
capture-to-result delay, to test a realistic Mac pipeline), `?approfile=human` (the autopilot plays like
a person: timing spread σ 90 ms, racket position error, partial steps, 5 % of balls with no swing),
`?approfile=user1` (round 6, with `?apclose=1`: fitted to a real MacBook Air session at 1.23 m — two
timing clusters on time and ~0.6 s early, a second swing after an early one, slow swings that the
webcam measures at 2–9 m/s, wrists leaving the picture on wide swings),
`?apjitter=` (extra random delivery delay of a 30 fps webcam-like feed) and `?apnoise=` (landmark noise,
1 = a MacBook camera at 2.5 m), `?apclose=1` (the autopilot stands 1.7 m from a camera at chest height
with its legs out of the picture: close mode), `?glasses=1` / `?stereo=1` / `?xrsim=1` (glasses mode),
`?attract=0`, `?mute=1`, `?sw=0` (no service worker), `?source=app` (the installed app's start URL),
`?input=swipe|camera|mouse` (swipe mode on any device / back to the camera; also `&view=behind|fp`,
`&stick=1`, `&tutorial=1`), `?people=sdf` (the procedural players instead of the realistic ones).
Round 4: `?venue=club|sunset|stadium`, `?challenge=<id>|daily`, `?career=<eventId>` (`&quick=1`: sets
to one game — 2-0 or a tie-break at 1-1), `?autoreplay=1|0`, `?firsthits=1` (the first-time timing prompt), `?screen=career|arcade|trophies|training|freeplay|event-intro|settings`
(with `&event=`, `&tab=`, `&fpmode=`).

Round 6 harnesses: `node dev/hud-audit.mjs tools/out/hud-audit '^drill-fh$' [--profile=user1
--aplatency=0.142 --reps=3 --after=1]` freezes the real app before contacts at 1710×876 @2x and
1920×1080 with a real player's saved settings and measures every visible HUD block against the ball,
its path to the contact, the racket and the central play region (anything above 0 in the central
region is a regression); `dev/hud-clean.html` shows the clean HUD's states (`&effort=` for the power
pips). Tests: `tests/clarity.test.mjs` (feedback line, play region, approach circle, ball visibility,
gaze), `tests/timing6.test.mjs` (contact in front, personal timing, held / late hits, effort and
pace), `tests/release6.test.mjs` (diagnostics, settings, swing-power presentation).

Round 5 (final) pages and harnesses: `dev/look.html` + `node dev/look-shot.mjs` (venue lighting and
materials), `dev/look-perf.html` (draw calls, triangles, GPU time), `dev/people.html?view=close|kits|strokes|match|replay|swing|turn|hands`
(the realistic athletes), `dev/mobile.html` + `node dev/mobile-bot.mjs <outDir>` (a Playwright iPhone 15 Pro
that swipes at real balls). Rebuild the athletes: `node tools/people/fetch-sources.mjs`, then
`npm i --no-save meshoptimizer@0.22 pngjs@7 @jsquash/webp`, `node tools/people/bake.mjs` and
`node tools/people/encode-textures.mjs --pmndrs <@pmndrs/assets dir>`. Tests: `tests/look.test.mjs`,
`tests/people.test.mjs`, `tests/swipe.test.mjs`, `tests/touch.test.mjs`, `tests/release7.test.mjs`.

Round 4 developer pages and harnesses: `dev/calibrate.html` (the close-mode body check),
`dev/humans.html` (skinned players, strokes, kits), `dev/venues.html` + `node dev/venues-shot.mjs` /
`node dev/venues-app-shot.mjs` (the three venues), `dev/audio-venues.html` (venue sound, umpire),
`dev/game-ui.html`, `node dev/game-shots.mjs` / `node dev/game-play-shots.mjs` (career, arcade, HUD,
results), `dev/rackets.html` (the five racket models).

**App packaging (PWA):** `manifest.webmanifest` (name, `start_url ./?source=app`, scope `./`, display
`fullscreen` → `standalone`, icons), `sw.js` (versioned caches: the precache list from
`tools/precache.mjs` with a content hash per file, so an update only downloads what changed; network
first for the page, `src/` and `styles/` so updates arrive; cache first for the immutable `vendor/`,
`models/`, `assets/`, `fonts/`, `icons/`; same-origin requests only) and `src/app/pwa.js` (registration,
*Update ready* notice, install button / Safari hint, display-mode detection, F full screen with Keyboard
Lock for Esc). Icons are original artwork generated by `tools/icons.mjs` (a padel racket whose holes form
a V, and a ball, on court blue).

Code map: `src/physics` (ball, court, racket impact, prediction), `src/rules` (referee, scoring),
`src/tracking` (camera, MediaPipe, body model with close mode, locomotion, racket track, strokes,
synthetic camera, autopilot), `src/game` (world, human controller, drawn swing, machine, coach, drills,
modes, session, career, arcade challenges, progression, achievements, callouts),
`src/render` (three.js scene, court kit and venues (`render/venues`), crowd, rackets, hands, your own
body, skinned humans and their animation (`render/animation`), effects, rear-view mirror, render
safety net), `src/xr` (glasses mode: WebHID driver, stereo renderer, panel), `src/audio` (synthesis, venue sound,
crowd, voices, umpire), `src/ui` (screens, HUD, calibration, career / arcade screens), and
`src/main.js` + `src/app/*` (boot, loop, flow, wiring, replay). The contract between modules is
`docs/SPEC.md`. Every runtime path is relative, so the site works from any sub-path (GitHub Pages).

**Deploy:** push to `main`; `.github/workflows/pages.yml` runs the unit tests, refreshes the precache
list and version in `sw.js` (`node tools/precache.mjs --write`) and publishes the repository root to
<https://mjplamann.github.io/vibora-padel/>. In the repository settings choose *Pages → Source: GitHub
Actions*. Installed apps pick the new version up as an *Update ready* notice.

## 8. Credits and licences

Víbora Padel is MIT licensed (`LICENSE`). It bundles three.js (MIT), MediaPipe Tasks Vision and the
pose landmarker models (Apache-2.0), the WebXR Input Profiles generic hand models (MIT, © Amazon) and
the Big Shoulders Display and Barlow Semi Condensed fonts (SIL OFL 1.1). The players are baked from
MakeHuman 1.1 assets (CC0; the AGPL MakeHuman application is not used or shipped). Lighting uses three
CC0 HDR panoramas (Poly Haven via @pmndrs/assets), about 0.57 MB, loaded per venue; detail normal maps
(CC0, @pmndrs/assets) about 0.24 MB. Details and licence files: `THIRD_PARTY_NOTICES.md`. Everything
else — the club and the other venues, court, glass, crowd, rackets, ball, textures and all sounds — is
generated procedurally (spoken lines use the system's voices). "VÍBORA" is a made-up club; no real brand is shown.
