function heatmapDiffusion() {
  var heat = [9, 2, 1, 3, 7, 2, 1, 4, 6];
  var previous = [9, 2, 1, 3, 7, 2, 1, 4, 6];
  var delta = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  var active = 4;

  for (var step = 0; step < 6; step++) {
    active = (step * 2 + 1) % heat.length;
    previous[active] = heat[active];
    var left = heat[(active + heat.length - 1) % heat.length];
    var right = heat[(active + 1) % heat.length];
    var next = Math.floor((left + heat[active] + right) / 3);
    delta[active] = next - heat[active];
    heat[active] = next;
  }
}

heatmapDiffusion();
