# The pictures

The amps, pedals and meter in `img/` are 3D models rendered with Blender. The red guitar is a picture (`tex/guitar.png`) and the archtop a 3D model (`tex/archtop.npz`, made by `pack_archtop.py`), both by Jon Solberg. To make them again (about 35 minutes on two cores):

    pip install bpy numpy pillow playwright
    bash all.sh

Fonts in `tex/`: SIL Open Font License 1.1, except Yellowtail (Apache 2.0).
