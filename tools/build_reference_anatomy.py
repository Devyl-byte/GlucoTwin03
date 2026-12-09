"""Build GlucoTwin's interactive teaching asset from the BodyParts3D 4.0 atlases.

Usage and source credit are in frontend/dashboard/public/models/README.md.
"""
import argparse
import csv
import hashlib
import json
import re
import struct
import zipfile
from collections import defaultdict
from pathlib import Path

import fast_simplification
import numpy as np

OUT = Path(__file__).resolve().parents[1] / "frontend/dashboard/public/models"
CREDIT = "BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International"
PALETTE = {
    "body_shell": ("b6cbd5", .57), "liver": ("71382f", .46),
    "pancreas": ("c9a384", .53), "gut": ("d59b94", .48),
    "muscle": ("9d4944", .62), "fat": ("e3c374", .65),
    "bone_landmarks": ("abc4c8", .72),
}


def merge(parts):
    points, cells, offset = [], [], 0
    for vertices, faces in parts:
        points.append(vertices)
        cells.append(faces + offset)
        offset += len(vertices)
    return np.concatenate(points), np.concatenate(cells)


def compact(v, f):
    used, ids = np.unique(f, return_inverse=True)
    return v[used], ids.reshape(f.shape)


def normals(v, f):
    triangles = v[f]
    face_normals = np.cross(triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0])
    averaged = np.zeros_like(v)
    for col in f.T:
        np.add.at(averaged, col, face_normals)
    return averaged / np.maximum(np.linalg.norm(averaged, axis=1, keepdims=True), 1e-12)


def adipose_samples(v):
    """Illustrative subcutaneous layers conforming to the reference flanks.

    Interpolate the radial skin surface in height/azimuth coordinates. Closed
    concentric rings give the teaching cutaway a smooth boundary at any zoom.
    """
    patches = []
    sectors, rings = 56, 12
    for side in (-1, 1):
        angle = np.arctan2(side*v[:, 0], v[:, 2])
        nearby = (abs(v[:, 1]-1.005)<.09) & (abs(angle-1.18)<.60)
        # The hands and forearms share some waist heights and azimuths.
        nearby &= np.hypot(v[:, 0], v[:, 2]) < .177
        skin = v[nearby]
        skin_angles = angle[nearby]
        radii = np.hypot(skin[:, 0], skin[:, 2])
        outer, inner, faces = [], [], []
        for ring in range(rings+1):
            r = ring/rings
            count = sectors if ring else 1
            for az in range(count):
                phase = 2*np.pi*az/count
                height = 1.005+.057*r*np.sin(phase)
                angle_at = 1.18+.34*r*np.cos(phase)
                d = (skin[:, 1]-height)**2+(.14*(skin_angles-angle_at))**2
                idx = np.argpartition(d, 7)[:8]
                radius = np.average(radii[idx], weights=1/(d[idx]+1e-8))
                radial = np.array([side*np.sin(angle_at), 0, np.cos(angle_at)])
                axis = np.array([0., height, 0.])
                outer.append(axis+radial*(radius-.003))
                inner.append(axis+radial*(radius-.004-.009*(1-r*r)))
            if ring == 0:
                continue
            first = 1+(ring-1)*sectors
            for i in range(sectors):
                j = (i+1)%sectors
                if ring == 1:
                    faces.append([0, first+i, first+j])
                else:
                    prev = first-sectors
                    faces.extend([[prev+i,first+i,first+j],[prev+i,first+j,prev+j]])
        front = np.array(faces)
        n = len(outer)
        faces = [*front, *(front[:, ::-1]+n)]
        for i in range(sectors):
            a, b = n-sectors+i, n-sectors+(i+1)%sectors
            faces.extend([[b,a,a+n],[b,a+n,b+n]])
        f = np.array(faces)
        if side < 0:
            f = f[:, ::-1]
        patches.append((np.vstack([outer,inner]),f))
    return merge(patches)


class Asset:
    def __init__(self):
        self.data = bytearray()
        self.triangles = 0
        self.extents = []
        self.g = {"asset": {"version": "2.0", "generator": "GlucoTwin atlas importer", "copyright": CREDIT},
                  "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [], "meshes": [],
                  "materials": [], "bufferViews": [], "accessors": [], "buffers": []}
        self.node("GlucoTwin_Anatomy")
        for key, (color, roughness) in PALETTE.items():
            srgb = np.array(list(bytes.fromhex(color))) / 255
            rgb = np.where(srgb <= .04045, srgb/12.92, ((srgb+.055)/1.055)**2.4)
            alpha = .48 if key == "bone_landmarks" else .22 if key == "body_shell" else 1
            self.g["materials"].append({"name": key+"_surface", "alphaMode": "BLEND" if alpha < 1 else "OPAQUE",
                "pbrMetallicRoughness": {"baseColorFactor": [*rgb.tolist(), alpha],
                                         "metallicFactor": 0, "roughnessFactor": roughness}})

    def node(self, name, parent=None, **extra):
        nodes = self.g["nodes"]
        idx = len(nodes)
        nodes.append({"name": name, **extra})
        if parent is not None:
            nodes[parent].setdefault("children", []).append(idx)
        return idx

    def accessor(self, arr, component, kind, target, bounds=False):
        self.data.extend(bytes((-len(self.data)) % 4))
        view = {"buffer": 0, "byteOffset": len(self.data), "byteLength": arr.nbytes, "target": target}
        self.data.extend(arr.tobytes())
        views, accessors = self.g["bufferViews"], self.g["accessors"]
        entry = {"bufferView": len(views), "componentType": component, "count": len(arr), "type": kind}
        if bounds:
            entry.update(min=arr.min(0).tolist(), max=arr.max(0).tolist())
        views.append(view)
        accessors.append(entry)
        return len(accessors)-1

    def mesh(self, key, v, f, budget, elements):
        if len(f) > budget:
            v, f = fast_simplification.simplify(v, f.astype(np.int32), target_count=budget)
        self.extents.extend([v.min(0), v.max(0)])
        self.triangles += len(f)
        index_type = (np.uint16, 5123) if len(v) <= 65535 else (np.uint32, 5125)
        p = self.accessor(v.astype("<f4"), 5126, "VEC3", 34962, bounds=True)
        n = self.accessor(normals(v, f).astype("<f4"), 5126, "VEC3", 34962)
        i = self.accessor(f.ravel().astype(index_type[0]), index_type[1], "SCALAR", 34963)
        meshes = self.g["meshes"]
        self.node(key, 0, mesh=len(meshes), extras={"sourceElements": elements})
        meshes.append({"name": key+"_geometry", "primitives": [{"attributes": {"POSITION": p, "NORMAL": n},
                       "indices": i, "material": list(PALETTE).index(key)}]})

    def save(self, target):
        self.data.extend(bytes((-len(self.data)) % 4))
        self.g["buffers"] = [{"byteLength": len(self.data)}]
        meta = json.dumps(self.g, ensure_ascii=False, separators=(",", ":")).encode()
        meta += b" " * ((-len(meta)) % 4)
        target.write_bytes(struct.pack("<4sII", b"glTF", 2, 28+len(meta)+len(self.data)) +
                           struct.pack("<I4s", len(meta), b"JSON") + meta +
                           struct.pack("<I4s", len(self.data), b"BIN\0") + self.data)


def build(partof, isa, table):
    files = {Path(path).stem: (archive, path) for archive in (isa, partof)
             for path in archive.namelist() if path.endswith(".obj")}
    groups = defaultdict(list)
    for _, name, element in list(csv.reader(table, delimiter="\t"))[1:]:
        groups[name].append(element)

    def read(element):
        archive, path = files[element]
        v, f = [], []
        for line in archive.read(path).splitlines():
            if line.startswith(b"v "):
                v.append(line.split()[1:4])
            elif line.startswith(b"f "):
                face = [int(token.partition(b"/")[0])-1 for token in line.split()[1:]]
                for j in range(1, len(face)-1):
                    f.append([face[0], face[j], face[j+1]])
        return np.asarray(v, float), np.asarray(f, np.int32)

    skin_id, = groups["skin"]
    original, skin_faces = read(skin_id)
    scale = 1.75 / np.ptp(original[:, 2])
    offset = original.min(0)[2]
    def orient(v):
        return np.column_stack([v[:, 0], v[:, 2] - offset, -v[:, 1] - 105]) * scale

    skin = orient(original)
    asset = Asset()
    asset.mesh("body_shell", skin, skin_faces, 30000, [skin_id])
    liver = ["FJ2409", "FJ2816", *["FJ"+str(i) for i in range(2818, 2825)]]
    gut = sorted(set(groups["stomach"]+groups["small intestine"]+groups["large intestine"]))
    muscle = [base+side for base in ["FJ1433","FJ1434","FJ1442","FJ1467","FJ1468","FJ1513","FJ1486"]
              for side in ("","M")]
    bones = sorted({element for name, elements in groups.items() for element in elements
                    if re.fullmatch(r"(?:left|right) (?:\w+ rib|\w+ costal cartilage|clavicle|scapula|hip bone|humerus)|sternum|\w+ (?:thoracic|lumbar) vertebra", name)})
    for key, elements, budget in [("liver", liver, 11000), ("pancreas", groups["parenchyma of pancreas"], 12000),
                                  ("gut", gut, 28000), ("muscle", muscle, 23000), ("bone_landmarks", bones, 25000)]:
        v, f = merge([read(e) for e in elements])
        asset.mesh(key, orient(v), f, budget, elements)
    v, f = adipose_samples(skin)
    asset.mesh("fat", v, f, 2800, [skin_id+" (derived teaching patches)"])

    def center(element):
        v = orient(read(element)[0])
        return ((v.min(0)+v.max(0))/2).round(5).tolist()

    anchors = {"body": [0, 1.01, 0], "liver": center("FJ2821"), "pancreas": center("FJ2629"),
               "gut": center("FJ2609"), "muscle": center("FJ1433"), "fat": v[v[:,0]>0].mean(0).round(5).tolist()}
    for name, location in anchors.items():
        asset.node("anchor_"+name, 0, translation=location)
    target = OUT / "glucotwin_anatomy.glb"
    asset.save(target)
    extents = np.asarray(asset.extents)
    stats = {"triangles": asset.triangles, "meshes": len(asset.g["meshes"]), "materials":len(PALETTE),
             "textures":0,"bytes":target.stat().st_size,"sha256":hashlib.sha256(target.read_bytes()).hexdigest(),
             "bounds":[extents.min(0).tolist(),extents.max(0).tolist()]}
    manifest = {"schemaVersion":1,"asset":target.name,"units":"meters","standingHeight":1.75,
                "axes":{"up":"+Y","anterior":"+Z","patientLeft":"+X"},"rootNode":"GlucoTwin_Anatomy",
                "shellNode":"body_shell","organGroups":{k:{"node":k,"anchor":"anchor_"+k} for k in anchors if k!="body"},
                "anchors":anchors,"optionalContextNodes":["bone_landmarks"],"anatomicalReviewStatus":"not_expert_reviewed",
                "representation":"BodyParts3D 4.0 reference anatomy with two illustrative subcutaneous fat patches",
                "attribution":CREDIT,"stats":stats}
    (OUT / "anatomy_manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False)+"\n",encoding="utf-8")
    print(stats)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ["partof_zip", "isa_zip", "partof_elements"]:
        parser.add_argument(arg, type=Path)
    args = parser.parse_args()
    with zipfile.ZipFile(args.partof_zip) as parts, zipfile.ZipFile(args.isa_zip) as limb_atlas, args.partof_elements.open(encoding="utf-8") as names:
        build(parts, limb_atlas, names)
