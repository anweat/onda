function functionMorph() {
  var x = -3;
  var y = 0;
  var probeX = -3;
  var probeY = 0;
  var coefficients = [2, 0, 1];

  for (var phase = 0; phase < 3; phase++) {
    coefficients[0] = 2 - phase;
    coefficients[1] = phase - 1;
    coefficients[2] = phase + 1;
    for (var sample = 0; sample < 7; sample++) {
      x = -3 + sample;
      y = coefficients[0] * x * x * 0.15 + coefficients[1] * x + coefficients[2];
      probeX = x;
      probeY = y;
    }
  }
}

functionMorph();
