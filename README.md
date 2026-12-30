# Klang

Listens to an isolated guitar and suggests a **Line 6 HX Stomp** preset with a similar tone. Then it listens to you through the pedal and corrects itself.

[![Klang: the suggested amp, cab and pedals with their settings](img/screenshot.webp)](https://jonsolberg.github.io/klang/)

You see the rig as it would stand in the room: amp, cab and pedals, with every knob where it should be. After a correction, what to turn is marked. Save it as an `.hlx` preset, or set it by hand.

Tested with real guitar through simulated amps, not yet on a real pedal.

## Use

**[Open Klang](https://jonsolberg.github.io/klang/)** in Chrome, Edge or Firefox. The sound stays on your device.

Or with [Node](https://nodejs.org) on Windows or Ubuntu:

```
node klang.js match guitar.wav --template exported.hlx
node klang.js refine klang.json guitar.wav me-through-the-pedal.wav
node klang.js serve
```

`serve` gives the page and a web service: `POST /analyse` (a WAV file), `/propose`, `/refine`, `/compare` and `/hlx` (JSON).

Play the **same part** as the recording when you correct. Other notes change the sound more than the amp does.

## Klang Bench

Klang has only been tested on simulated amps. **[Klang Bench](https://jonsolberg.github.io/klang/bench.html)** is the tool for finding out if it also works on a real pedal. You don't need it to use Klang.

It plays a recorded guitar through the pedal, turns the knobs over MIDI or USB, and listens to what comes back:

1. **Sound path:** does the sound come back, how loud and how late?
2. **Repeats:** does the same setting sound the same every time?
3. **Controls:** does every knob change the sound?
4. **Sounds:** records every amp or preset once.
5. **Find a hidden sound:** the real test. Klang has to find a secret setting just by listening.

**Save report** gives a file with the results. The bench can also record the pedal at random settings, as material for improving Klang later.

Works with HX Stomp, Strymon Iridium and TONEX One, in Chrome or Edge on a computer. No pedal? Press **Simulated pedal** to see how it works.

## In your own program

[`src/klang.js`](src/klang.js) is one file without dependencies, for browsers, WebViews, workers and Node:

```js
const target = Klang.analyse(samples, rate)
let recipe = Klang.propose(target)                 // blocks and settings as JSON
recipe = Klang.refine(recipe, target, heard)       // heard = Klang.analyse(you through the pedal)
const { recipe: safe } = Klang.check(recipe, catalog)   // only what the pedal really has
```

## Tests

`node test/bench.js` runs the bench against simulated pedals.
`node test/loop.js <folder>` and `node test/echo.js <folder>`, with a folder of dry guitar WAV files.
`node tools/train.js <folder>` teaches it to judge distortion again.

## Credits

- [GuitarJam](https://huggingface.co/datasets/Julian-br/GuitarJam) by Julian-br (CC0): dry guitar for training and tests
- [TonexOneController](https://github.com/Builty/TonexOneController) by Builty (Apache 2.0) and [tonex_controller](https://github.com/vit3k/tonex_controller) by vit3k: how to talk to the TONEX One
- [helix-modeler](https://github.com/jasonhamilton/helix-modeler) by Jason Hamilton (MIT): plate reverb measurements, lessons from its tests, and how to send sound through the HX Stomp over USB

## Support

Klang is free, open source and has no ads. If you find it useful, you can
[support me on Ko-fi](https://ko-fi.com/jonsolberg) ❤️

[![Support me on Ko-fi](https://img.shields.io/badge/Ko--fi-support%20me-FF5E5B?logo=ko-fi&logoColor=white)](https://ko-fi.com/jonsolberg)

## License

Copyright © 2026 Jon Solberg

This program is free software: you can redistribute it and/or modify it under the terms of the
GNU General Public License as published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without
even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
[GNU General Public License](LICENSE) for more details.
