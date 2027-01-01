#!/bin/zsh -l
# Double-click to open the Fixate admin area on this computer.
cd "${0:A:h}" && exec node scripts/admin-web.js
