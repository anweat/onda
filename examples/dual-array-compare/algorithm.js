function compareWindows() {
  var left = [8, 3, 5, 1];
  var right = [3, 5, 8, 1];
  var scratch = [0, 0, 0, 0];
  var i = 0;
  var j = 0;

  for (var step = 0; step < 4; step++) {
    i = step;
    j = 3 - step;
    scratch[step] = left[i] - right[j];
    if (left[i] > right[j]) {
      var tmp = left[i];
      left[i] = right[j];
      right[j] = tmp;
    }
  }
}

compareWindows();
