import torch
import torchvision.transforms as transforms
import torchvision.models as models
from PIL import Image
import numpy as np

class FeatureExtractor:
    def __init__(self):
        # Sử dụng ResNet18 để trích xuất chuẩn Vector 512 chiều khớp với pgvector(512)
        try:
            self.model = models.resnet18(weights=models.ResNet18_Weights.DEFAULT)
        except Exception:
            self.model = models.resnet18(pretrained=True)

        self.model.eval()

        # Loại bỏ lớp FC cuối cùng, giữ lại lớp avgpool sinh ra vector 512-D
        self.model = torch.nn.Sequential(*list(self.model.children())[:-1])

        self.transform = transforms.Compose([
            transforms.Resize((224, 224)),
            transforms.ToTensor(),
            transforms.Normalize(
                mean=[0.485, 0.456, 0.406],
                std=[0.229, 0.224, 0.225]
            )
        ])

    def extract(self, img_path: str) -> list:
        try:
            img = Image.open(img_path).convert('RGB')
            tensor = self.transform(img).unsqueeze(0)

            with torch.no_grad():
                features = self.model(tensor)
                features = features.squeeze().numpy()

            # Chuẩn hóa L2 Norm (Unit Vector 512D)
            norm = np.linalg.norm(features)
            if norm > 0:
                features = features / norm

            return features.tolist()
        except Exception as e:
            print(f"[Error Feature Extraction]: {e}")
            return [0.0] * 512

extractor = FeatureExtractor()