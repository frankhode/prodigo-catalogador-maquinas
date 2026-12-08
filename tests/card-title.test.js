import {test} from 'node:test';
import assert from 'node:assert/strict';
import {machineCardTitle} from '../assets/core.js';
const cases=[
  [
    {
      "brand": "Olivetti",
      "model": "Lettera 22",
      "version": "Segunda serie",
      "year": "ca. 1955"
    },
    "Olivetti Lettera 22 Segunda serie (ca. 1955)"
  ],
  [
    {
      "brand": "Adler",
      "model": "Tippa",
      "version": "",
      "year": "1970"
    },
    "Adler Tippa (1970)"
  ],
  [
    {
      "brand": "Royal",
      "model": "Quiet De Luxe",
      "version": "Exportación",
      "year": ""
    },
    "Royal Quiet De Luxe Exportación"
  ],
  [
    {
      "recordKind": "document",
      "documentTitle": "Manual",
      "version": "X",
      "year": "1950"
    },
    "Manual"
  ],
  [
    {
      "brand": " ",
      "model": "",
      "version": null,
      "year": null
    },
    "Máquina sin identificar"
  ]
];
test('título de grilla: marca, modelo, versión y año; omite campos vacíos y conserva documentos',()=>{
  for(const [record,expected] of cases)assert.equal(machineCardTitle(record),expected);
});
