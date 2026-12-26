// Sky Deck: a narrow blue deck on steel stilts, winding down a wooded hillside in U-turns and spirals.
// Tyre to tyre it is 4.8 m, two karts and a little. Turns of 360 degrees and more pass under themselves.
const spiral = (turn, len, more) => ({ len, turn, grade: 0.085, width: 4.4, tag: 'spiral', ...more });
const uturn = (turn, more) => ({ len: 42, turn, grade: 0.07, width: 4.4, tag: 'hairpin', ...more });
const run = (len, turn = 0, grade = 0.1, more) => ({ len, turn, grade, width: 3.6, tag: 'run', ...more });

export default {
  id: 'skydeck', name: 'Sky Deck', place: 'Forest hills, late afternoon', blurb: 'A narrow blue deck on stilts, high over the trees. Spirals, U-turns, and tyres on both sides.',
  difficulty: 2, grade: 0.1, shoulder: 'gravel', wild: 'gravel', runout: 70, designSpeed: 12, easeTurn: 4, heading: 20,
  stilts: 7, sounds: 'alpine', kart: 'skytub',
  land: { relief: 13, scale: 120, ridge: 0, reach: 60 },
  sections: [
    { len: 70, grade: 0.07, width: 6, surface: 'deck', left: 'tyres', right: 'tyres', tag: 'start' },
    run(80, 14, 0.11),
    uturn(172),
    run(110, -12),
    spiral(-540, 112),
    run(80, 16, 0.11),
    run(60, -20, 0.09),
    uturn(180),
    run(100, 14, 0.1),
    spiral(-360, 76),
    run(90, -16, 0.12),
    uturn(-176),
    run(70, 26),
    run(80, -28, 0.09),
    uturn(184),
    run(150, -8, 0.11, { tag: 'straight' }),
    spiral(-540, 114),
    run(110, 14),
    uturn(170),
    run(70, 24),
    run(60, -26),
    spiral(-360, 76),
    run(100, 10, 0.115),
    uturn(-166),
    run(90, 18, 0.1),
    run(80, -24, 0.1),
    uturn(176),
    run(170, 10, 0.11, { tag: 'straight' }),
    uturn(-172),
    run(130, -14, 0.1, { width: 4.2, tag: 'finish' }),
    { len: 72, grade: 0.0, width: 6, tag: 'runout' },
  ],
};
