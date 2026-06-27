function gradientDescent() {
  var theta = 2.5;
  var loss = theta * theta;
  var learningRate = 0.25;

  for (var iter = 0; iter < 8; iter++) {
    var grad = 2 * theta;
    theta = theta - learningRate * grad;
    loss = theta * theta;
  }
}

gradientDescent();
