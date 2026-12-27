// Masunungure, Subdivision C of Lot 4 (project 16): the working plan spec built from the project (Dec 2026).
// A remainder between Lots 2 and 4 on the parent's back boundary A4-3B-2B-1B-PG6.
export const masunungureSpec = {
 "scale": "auto",
 "orientation": "landscape",
 "beacons": [
  {
   "name": "2A",
   "X": 2148832.94,
   "Y": -91484.9,
   "symbol": "placed",
   "label": "auto"
  },
  {
   "name": "2B",
   "X": 2148876.85,
   "Y": -91554.63,
   "symbol": "placed",
   "label": "auto"
  },
  {
   "name": "1B",
   "X": 2148914.46,
   "Y": -91531.05,
   "symbol": "placed",
   "label": "auto"
  },
  {
   "name": "1A",
   "X": 2148870.55,
   "Y": -91461.32,
   "symbol": "placed",
   "label": "auto"
  },
  {
   "name": "A3",
   "X": 2148720.4,
   "Y": -91541.3,
   "symbol": "placed",
   "label": "auto"
  },
  {
   "name": "A4",
   "X": 2148770.48,
   "Y": -91621.34,
   "symbol": "found",
   "label": "auto"
  },
  {
   "name": "4C",
   "X": 2148785.27,
   "Y": -91521.87,
   "symbol": "placed",
   "label": "auto"
  },
  {
   "name": "4D",
   "X": 2148775.72,
   "Y": -91506.61,
   "symbol": "placed",
   "label": "auto"
  },
  {
   "name": "3B",
   "X": 2148836.65,
   "Y": -91579.84,
   "symbol": "placed",
   "label": "auto"
  },
  {
   "name": "3C",
   "X": 2148800.52,
   "Y": -91512.31,
   "symbol": "placed",
   "label": "auto"
  },
  {
   "name": "PG6",
   "X": 2148952.07,
   "Y": -91507.47,
   "symbol": "found",
   "label": "auto"
  },
  {
   "name": "1D",
   "X": 2148908.14,
   "Y": -91437.75,
   "symbol": "placed",
   "label": "auto"
  },
  {
   "name": "RD",
   "X": 2148802.32,
   "Y": -91504.1,
   "symbol": "placed",
   "label": "auto"
  },
  {
   "name": "PG7",
   "X": 2148901.77,
   "Y": -91427.58,
   "symbol": "found",
   "label": "auto"
  },
  {
   "name": "A10",
   "X": 2148438.69,
   "Y": -91494.97,
   "symbol": "found",
   "label": "auto"
  },
  {
   "name": "A11",
   "X": 2148422.71,
   "Y": -91505,
   "symbol": "found",
   "label": "auto"
  },
  {
   "name": "A1",
   "X": 2148620.22,
   "Y": -91381.19,
   "symbol": "found",
   "label": "auto"
  },
  {
   "name": "A5",
   "X": 2148820.48,
   "Y": -91701.45,
   "symbol": "found",
   "label": "auto"
  },
  {
   "name": "A9",
   "X": 2148488.63,
   "Y": -91574.84,
   "symbol": "found",
   "label": "auto"
  }
 ],
 "parcels": [
  {
   "label": "LOT 2",
   "ring": [
    "2A",
    "2B",
    "1B",
    "1A"
   ]
  },
  {
   "label": "LOT 3",
   "ring": [
    "A3",
    "A4",
    "4C",
    "4D"
   ]
  },
  {
   "label": "LOT 4",
   "ring": [
    "A4",
    "3B",
    "3C",
    "4C"
   ]
  },
  {
   "label": "LOT 1",
   "ring": [
    "1A",
    "1B",
    "PG6",
    "1D"
   ]
  },
  {
   "label": "ROAD",
   "ring": [
    "4D",
    "4C",
    "3C",
    "RD",
    "1D",
    "PG7"
   ]
  }
 ],
 "title": [
  "WORKING PLAN OF"
 ],
 "certificate": {
  "line1": "Surveyed by me,",
  "line2": "Land Surveyor"
 },
 "approvalBox": true,
 "roads": [
  {
   "name": "Road",
   "from": "PG6",
   "to": "1D",
   "part": "name"
  },
  {
   "name": "31,49m",
   "from": "PG6",
   "to": "1D",
   "part": "width"
  }
 ],
 "roadOffshoots": [
  {
   "from": "PG6",
   "to": "1D",
   "end": "from",
   "name": "Road"
  },
  {
   "from": "1D",
   "to": "1A",
   "end": "to",
   "name": "Road"
  }
 ],
 "remainderBoundary": [
  {
   "from": "3B",
   "to": "2B"
  }
 ],
 "remainderLabel": "REMAINDER",
 "remainderRing": [
  "3C",
  "3B",
  "2B",
  "2A",
  "RD"
 ],
 "connections": [
  {
   "from": "2B",
   "to": "A4"
  },
  {
   "from": "4D",
   "to": "PG7"
  },
  {
   "from": "3B",
   "to": "PG6"
  },
  {
   "from": "1D",
   "to": "PG7"
  }
 ]
}
