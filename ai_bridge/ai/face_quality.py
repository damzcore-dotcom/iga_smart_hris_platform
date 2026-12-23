"""
Face Quality Checker - Filters out low quality face regions (blurry, dark, small, off-angle).
"""
import cv2
import numpy as np


class FaceQualityChecker:
    def __init__(
        self,
        # CCTV-tuned defaults: the old values (min_size 80, det 0.55, blur 50) were tuned for
        # close-up webcam enrollment and silently filtered out the smaller/slightly-blurred
        # faces of people walking at a distance down a corridor — so the live sensor drew no
        # box at all (PERBAIKAN_DETEKSI_WAJAH_CCTV.md). Looser defaults let those faces be
        # detected & boxed. All values remain overridable via env (MIN_FACE_SIZE, etc.).
        min_size: int = 45,
        min_det_score: float = 0.45,
        min_blur_var: float = 20.0,
        min_brightness: float = 35.0,
        max_brightness: float = 230.0,
        max_yaw_asymmetry: float = 0.55
    ):
        import os
        self.min_size = int(os.getenv("MIN_FACE_SIZE", min_size))
        self.min_det_score = float(os.getenv("MIN_DETECTION_SCORE", min_det_score))
        self.min_blur_var = float(os.getenv("MIN_BLUR_VAR", min_blur_var))
        self.min_brightness = float(os.getenv("MIN_BRIGHTNESS", min_brightness))
        self.max_brightness = float(os.getenv("MAX_BRIGHTNESS", max_brightness))
        self.max_yaw_asymmetry = float(os.getenv("MAX_YAW_ASYMMETRY", max_yaw_asymmetry))

    def check(self, face_region: np.ndarray, det_score: float, kps: np.ndarray = None, check_pose: bool = True) -> dict:
        """
        Check face image quality.
        check_pose=False melewati gate sudut wajah (yaw). Dipakai saat ENROLLMENT
        yang memang sengaja mengambil pose menoleh kiri/kanan/atas/bawah — kalau
        gate ini aktif, fase menoleh akan selalu ditolak "Extreme face angle/pose".
        Pipeline pengenalan live tetap memakai default (check_pose=True).
        Returns:
            dict: {
                "passed": bool,
                "reason": str (if failed),
                "metrics": {
                    "blur_score": float,
                    "brightness": float,
                    "width": int,
                    "height": int,
                    "det_score": float,
                    "yaw_asymmetry": float
                }
            }
        """
        h, w = face_region.shape[:2]
        metrics = {
            "blur_score": 0.0,
            "brightness": 127.0,
            "width": w,
            "height": h,
            "det_score": det_score,
            "yaw_asymmetry": 0.0
        }

        # 1. Size check
        if w < self.min_size or h < self.min_size:
            return {
                "passed": False,
                "reason": f"Face too small ({w}x{h} px, min {self.min_size}x{self.min_size})",
                "metrics": metrics
            }

        # 2. Detection score check
        if det_score < self.min_det_score:
            return {
                "passed": False,
                "reason": f"Detection score too low ({det_score:.2f} < {self.min_det_score:.2f})",
                "metrics": metrics
            }

        # Convert to grayscale for blur and brightness analysis
        gray = cv2.cvtColor(face_region, cv2.COLOR_BGR2GRAY)

        # 3. Brightness check
        brightness = float(np.mean(gray))
        metrics["brightness"] = brightness
        if brightness < self.min_brightness:
            return {
                "passed": False,
                "reason": f"Image too dark ({brightness:.1f} < {self.min_brightness})",
                "metrics": metrics
            }
        if brightness > self.max_brightness:
            return {
                "passed": False,
                "reason": f"Image too bright/overexposed ({brightness:.1f} > {self.max_brightness})",
                "metrics": metrics
            }

        # 4. Blur check using Laplacian variance
        blur_var = cv2.Laplacian(gray, cv2.CV_64F).var()
        metrics["blur_score"] = float(blur_var)
        if blur_var < self.min_blur_var:
            return {
                "passed": False,
                "reason": f"Image blurry (Laplacian variance {blur_var:.1f} < {self.min_blur_var})",
                "metrics": metrics
            }

        # 5. Yaw asymmetry check using keypoints (if provided)
        # kps: shape (5, 2)
        # Left eye: kps[0], Right eye: kps[1], Nose: kps[2]
        if check_pose and kps is not None and len(kps) >= 3:
            try:
                left_eye = kps[0]
                right_eye = kps[1]
                nose = kps[2]

                # Horizontal coordinate distances
                d_left = abs(nose[0] - left_eye[0])
                d_right = abs(right_eye[0] - nose[0])

                if (d_left + d_right) > 0:
                    yaw_asymmetry = abs(d_left - d_right) / (d_left + d_right)
                else:
                    yaw_asymmetry = 0.0

                metrics["yaw_asymmetry"] = float(yaw_asymmetry)
                if yaw_asymmetry > self.max_yaw_asymmetry:
                    return {
                        "passed": False,
                        "reason": f"Extreme face angle/pose (yaw asymmetry {yaw_asymmetry:.2f} > {self.max_yaw_asymmetry:.2f})",
                        "metrics": metrics
                    }
            except Exception as e:
                # Non-fatal, skip pose check if it fails
                pass

        return {
            "passed": True,
            "reason": "",
            "metrics": metrics
        }
