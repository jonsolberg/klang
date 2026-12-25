mkdir -p tex out; python3 tex.py; (python3 -m http.server 8123 & P=$!; sleep 1; python3 prints.py; kill $P)
for w in eq delay reverb meter plugl plugr cap; do python3 scene.py $w hi out/$w; done
for k in cali us essex plexi; do python3 scene.py $k hi out/$k crop; done
python3 scene.py brit2204 hi out/room
python3 scene.py cables hi out/cables
python3 pack.py
