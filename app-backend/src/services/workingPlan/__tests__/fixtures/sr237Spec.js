// SR 237 (Scenic 1, stand 973 Shurugwi Township) as SurveyPlanMapView builds it, Dec 2026: 1344 on a
// 7 m side between two offshoots, the road carried on past SLC and SLE, and the SLE -> DB tie.
export const sr237Spec = {
 "scale": 2500,
 "orientation": "landscape",
 "beacons": [
  {
   "name": "SLA",
   "X": 2176499.96,
   "Y": -103527.82,
   "symbol": "placed",
   "label": "auto"
  },
  {
   "name": "SLB",
   "X": 2176637.67,
   "Y": -103539.95,
   "symbol": "placed",
   "label": "auto"
  },
  {
   "name": "SLC",
   "X": 2176735.18,
   "Y": -103573.21,
   "symbol": "placed",
   "label": "auto"
  },
  {
   "name": "SLE",
   "X": 2176762.14,
   "Y": -103494.17,
   "symbol": "found",
   "label": "auto"
  },
  {
   "name": "1345A",
   "X": 2176708.74,
   "Y": -103493.47,
   "symbol": "found",
   "label": "auto"
  },
  {
   "name": "REMA",
   "X": 2176701.33,
   "Y": -103493.38,
   "symbol": "found",
   "label": "auto"
  },
  {
   "name": "97Z",
   "X": 2176499.202,
   "Y": -103490.745,
   "symbol": "found",
   "label": "auto"
  },
  {
   "name": "SCENIC",
   "X": 2176575.408,
   "Y": -103479.983,
   "symbol": "ws",
   "label": "auto"
  },
  {
   "name": "DB",
   "X": 2177217.773,
   "Y": -103500.102,
   "symbol": "found",
   "label": "auto"
  }
 ],
 "parcels": [
  {
   "label": "973",
   "ring": [
    "SLA",
    "SLB",
    "SLC",
    "SLE",
    "1345A",
    "REMA",
    "97Z"
   ]
  }
 ],
 "title": [
  "WORKING PLAN OF",
  "STAND 973 SHURUGWI TOWNSHIP"
 ],
 "certificate": {
  "line1": "Surveyed by me,",
  "line2": "Land Surveyor"
 },
 "approvalBox": true,
 "notes": [
  {
   "text": "State Land",
   "X": 2176565.42990069,
   "Y": -103572.31550502939,
   "side": {
    "from": "SLA",
    "to": "SLB"
   }
  },
  {
   "text": "State Land",
   "X": 2176673.9704417107,
   "Y": -103593.09364939266,
   "side": {
    "from": "SLB",
    "to": "SLC"
   }
  },
  {
   "text": "1345",
   "X": 2176735.945677755,
   "Y": -103455.24401130028,
   "side": {
    "from": "SLE",
    "to": "1345A"
   }
  },
  {
   "text": "1344",
   "X": 2176705.5035399715,
   "Y": -103454.84854235484,
   "side": {
    "from": "1345A",
    "to": "REMA"
   }
  },
  {
   "text": "1694",
   "X": 2176600.768888399,
   "Y": -103453.48647483655,
   "side": {
    "from": "REMA",
    "to": "97Z"
   }
  }
 ],
 "roads": [
  {
   "name": "Road",
   "from": "SLC",
   "to": "SLE",
   "part": "name"
  }
 ],
 "contiguous": [
  {
   "from": "SLA",
   "to": "SLB",
   "end": "mid"
  },
  {
   "from": "SLB",
   "to": "SLC",
   "end": "mid"
  },
  {
   "from": "SLE",
   "to": "1345A",
   "end": "to"
  },
  {
   "from": "1345A",
   "to": "REMA",
   "end": "to"
  },
  {
   "from": "REMA",
   "to": "97Z",
   "end": "to"
  }
 ],
 "roadOffshoots": [
  {
   "from": "SLC",
   "to": "SLE",
   "end": "both",
   "name": "Road"
  }
 ],
 "beaconAbutters": {
  "SLE": [
   {
    "label": "1345",
    "toward": "NW"
   },
   {
    "label": "973",
    "toward": "NE"
   },
   {
    "label": "Road",
    "toward": "S"
   }
  ],
  "DB": [
   {
    "label": "Sebanga Park Township",
    "toward": "S"
   }
  ]
 },
 "connections": [
  {
   "from": "SLE",
   "to": "DB"
  }
 ],
 "sheetSize": "A4",
 "baseOffshoots": {
  "SLE": [
   {
    "X": 2176763.753657843,
    "Y": -103489.43754732025
   }
  ],
  "1345A": [
   {
    "X": 2176710.354405145,
    "Y": -103488.73780219897
   }
  ],
  "REMA": [
   {
    "X": 2176696.5983598833,
    "Y": -103491.76396107602
   }
  ],
  "97Z": [
   {
    "X": 2176499.1001468315,
    "Y": -103485.74603751443
   }
  ]
 },
 "baseAbutters": {
  "SLE": [
   {
    "baseId": "base:1",
    "label": "1345",
    "kind": "stand",
    "bearing": 314.99332540755415,
    "distanceM": 30.387997180061628
   }
  ],
  "1345A": [
   {
    "baseId": "base:1",
    "label": "1345",
    "kind": "stand",
    "bearing": 213.0810618149824,
    "distanceM": 38.08924194284773
   },
   {
    "baseId": "base:3",
    "label": "1344",
    "kind": "stand",
    "bearing": 289.95756794444304,
    "distanceM": 32.45257595106451
   }
  ],
  "REMA": [
   {
    "baseId": "base:3",
    "label": "1344",
    "kind": "stand",
    "bearing": 276.87472970695865,
    "distanceM": 30.63390849653511
   },
   {
    "baseId": "base:4",
    "label": "1694",
    "kind": "stand",
    "bearing": 349.925206990378,
    "distanceM": 137.3249911195952
   }
  ],
  "97Z": [
   {
    "baseId": "base:4",
    "label": "1694",
    "kind": "stand",
    "bearing": 197.72384237911118,
    "distanceM": 70.2551990867836
   }
  ]
 },
 "inset": {
  "scale": 100000,
  "beacons": [
   {
    "name": "333/S",
    "X": 2173320.04,
    "Y": -103842.75,
    "symbol": "trig",
    "cpName": "Sebanga"
   },
   {
    "name": "332/S",
    "X": 2176681.81,
    "Y": -95602.28,
    "symbol": "trig",
    "cpName": "Aberfoyle"
   },
   {
    "name": "334/S",
    "X": 2180484.47,
    "Y": -100193.57,
    "symbol": "trig",
    "cpName": "Mont Dor"
   },
   {
    "name": "6091/V",
    "X": 2175855.76,
    "Y": -103948.42,
    "symbol": "ocp",
    "cpName": "O.C.P"
   },
   {
    "name": "SLE",
    "X": 2176762.14,
    "Y": -103494.17,
    "symbol": "found"
   }
  ]
 }
}
