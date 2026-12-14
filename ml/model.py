import torch
from torch import nn


def network():
    layers = []
    for index, (inputs, outputs) in enumerate([(4, 16), (16, 32), (32, 64), (64, 128)]):
        layers.extend([nn.Conv2d(inputs, outputs, 3, padding=1), nn.ReLU()])
        if index < 3:
            layers.append(nn.MaxPool2d(2))
    return nn.Sequential(
        *layers,
        nn.AdaptiveAvgPool2d(1),
        nn.Flatten(),
        nn.Dropout(0.2),
        nn.Linear(128, 1),
    )


def scores(batch, path):
    import cv2

    net = cv2.dnn.readNetFromONNX(str(path))
    net.setInput(batch)
    return torch.from_numpy(net.forward()).sigmoid().flatten().numpy() * 100
