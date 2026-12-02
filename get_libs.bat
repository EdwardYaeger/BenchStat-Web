@echo off
cd /d "%~dp0"
if not exist libs mkdir libs
echo Downloading jStat and Plotly.js ...
curl -L -f -o libs\jstat.min.js https://cdn.jsdelivr.net/npm/jstat@1.9.6/dist/jstat.min.js
curl -L -f -o libs\jstat.js https://cdn.jsdelivr.net/npm/jstat@1.9.6/dist/jstat.js
curl -L -f -o libs\plotly.min.js https://cdn.jsdelivr.net/npm/plotly.js-dist-min@2.35.2/plotly.min.js
curl -L -f -o libs\LICENSE-jstat.txt https://cdn.jsdelivr.net/npm/jstat@1.9.6/LICENSE
curl -L -f -o libs\LICENSE-plotly.txt https://cdn.jsdelivr.net/npm/plotly.js-dist-min@2.35.2/LICENSE
dir libs > libs\_download_log.txt
echo DONE >> libs\_download_log.txt
