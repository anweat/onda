function neuralPropagation() {
  var activations = [1, 0, 0, 0];
  var weights = [1, 0, 1, 1, 0, 1, 0, 1, 1];
  var layer = 0;

  for (var step = 0; step < 4; step++) {
    layer = step;
    var source = activations[step];
    activations[step] = source + 1;
    activations[(step + 1) % activations.length] = activations[(step + 1) % activations.length] + source + 1;
    activations[(step + 2) % activations.length] = activations[(step + 2) % activations.length] + weights[step + 1];
    weights[(step * 2) % weights.length] = weights[(step * 2) % weights.length] + 1;
  }
}

neuralPropagation();
