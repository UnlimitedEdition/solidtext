# Uputstvo za Solidtext

Šest kratkih koraka, od jedne daske do cevovoda. Svaki program nalepi u editor ili pokreni `node bin/solidtext.mjs check fajl.solid`.

## 1. Prvi deo

Program počinje verzijom i jednom scenom. Deo mora da ima ime, oblik i boju. Y osa ide nagore, mere imaju jedinicu, a kvadar je centriran oko nule.

```solidtext
solidtext 0.6;
scene Shelf {
  part board = box(800mm, 20mm, 250mm) color #b08d5b;
}
```

## 2. Parametri i položaj

`param` je broj koji korisnik sme da menja; editor od njega sam napravi klizač. `let` je vrednost izračunata iz drugih. `at(x, y, z)` pomera centar dela.

```solidtext
solidtext 0.6;
scene Shelf {
  param width = 800mm;
  param depth = 250mm;
  let side = width / 2 - 10mm;

  part board = box(width, 20mm, depth) color #b08d5b at(0mm, 300mm, 0mm);
  part left = box(20mm, 290mm, depth) color #8a6a4a at(-side, 145mm, 0mm);
  part right = box(20mm, 290mm, depth) color #8a6a4a at(side, 145mm, 0mm);
}
```

## 3. Ponavljanje

`repeat row(i, pickets)` pravi sadržaj po jednom za svako i od 0 do pickets - 1. Svaka kopija ima svoje ime, na primer `Fence/row[3]/picket`. `chamfer` obara ivice.

```solidtext
solidtext 0.6;
scene Fence {
  param pickets = 12;
  param gap = 110mm;

  repeat row(i, pickets) {
    part picket = box(80mm, 900mm, 18mm) chamfer(3mm) color #c8b294
      at((i - (pickets - 1) / 2) * gap, 450mm, 0mm);
  }
  part rail = box(pickets * gap, 60mm, 30mm) color #a8916f at(0mm, 650mm, -24mm);
}
```

## 4. Otvori, metal i težina

Otvori idu kroz celu visinu i ne smeju da dodirnu ivicu ni jedan drugi. `material(metalnost, hrapavost)` određuje izgled, a `density` daje težinu u spisku materijala.

```solidtext
solidtext 0.6;
scene Flange {
  param bolts = 8;
  param circle = 75mm;
  let step = 360deg / bolts;

  part disc = cylinder(100mm, 20mm, 96)
    hole(40mm, 0mm, 0mm, 96)
    holes(i, bolts)(6mm, circle * cos(i * step), circle * sin(i * step), 32)
    color #9aa4a9 material(1, 0.35) density(7850);
}
```

## 5. Komponente i uslovi

`component` je tvoj sopstveni sklop sa ulaznim vrednostima, a `instance` ga postavlja. `if ime (uslov) { }` dodaje delove samo kad treba, a `if(uslov, a, b)` bira vrednost.

```solidtext
solidtext 0.6;
scene Cabinets {
  param count = 3;
  param doors = true;

  component cabinet(w, finish) {
    part body = box(w - 4mm, 700mm, 500mm) color #e9e4da at(0mm, 350mm, 0mm);
    if front (doors) {
      part door = box(w - 8mm, 690mm, 20mm) color finish at(0mm, 350mm, 260mm);
    }
  }
  repeat row(i, count) {
    instance unit = cabinet(600mm, if(mod(i, 2) == 0, #5f7d6c, #d9cdb8))
      at((i - (count - 1) / 2) * 600mm, 0mm, 0mm);
  }
}
```

## 6. Cevi

`pipe(spoljni poluprečnik, unutrašnji, poluprečnik kolena, segmenti, tačke...)` prati tačke i sam pravi kolena. Spisak materijala daje dužinu, kolena i težinu.

```solidtext
solidtext 0.6;
scene Line {
  param radius = 30mm;
  param rise = 800mm;

  part run = pipe(radius, radius - 3mm, radius * 3, 48,
    0mm, 0mm, 0mm,
    0mm, rise, 0mm,
    1200mm, rise, 0mm,
    1200mm, rise, 900mm) color #2f7f9e density(7850);
}
```

## Oblici

| Oblik | Kako se piše |
|---|---|
| box | `box(width, height, depth)` |
| cylinder | `cylinder(radius, height, segments)` |
| tube | `tube(outerRadius, innerRadius, height, segments)` |
| cone | `cone(bottomRadius, topRadius, height, segments)` |
| sphere | `sphere(radius, segments)` |
| extrude | `extrude(height, x1, z1, x2, z2, x3, z3, ...)` |
| lathe | `lathe(segments, radius1, y1, radius2, y2, ...)` |
| loft | `loft(segments, height, bottomRadius, topRadius, twist, layers)` |
| pipe | `pipe(outerRadius, innerRadius, bendRadius, segments, x1, y1, z1, ...)` |

## Redosled u delu

oblik, otvori ili chamfer/fillet, color, material, glow, density, at, rotate, spin. Obavezni su samo oblik i boja.

## Česte poruke

| Poruka | Šta znači |
|---|---|
| Expected length, received scalar | Fali jedinica: 20mm, a ne 20. |
| Expected 'color' | Svaki deo mora da ima boju, pre at i rotate. |
| crosses or touches | Otvor je preblizu ivici. Predlog kaže najveći poluprečnik koji staje. |
| Duplicate or shadowed name | Ime je već zauzeto ovde ili u okruženju. Izaberi drugo. |
| Unknown or forward reference | Pogrešno napisano ime ili je definisano tek niže. |

Sva pravila i ograničenja su u fajlu [language.md](language.md), na engleskom.
