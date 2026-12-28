// The gateway's answer for an invented booking (app/services/pnr_converter.py), used by pnr-converter-475.spec.ts.
export const CONVERSION = {
 "pnr": "SAMPLE",
 "trip_type": "round_trip",
 "route": "KHI-DXB-LHR-DXB-KHI",
 "travel_date": "2027-01-15",
 "flights": [
  {
   "airline_code": "EK",
   "airline_name": "Emirates",
   "flight_number": "601",
   "origin": {
    "code": "KHI",
    "city": "Karachi",
    "airport": "Jinnah International Airport"
   },
   "destination": {
    "code": "DXB",
    "city": "Dubai",
    "airport": "Dubai International Airport"
   },
   "departure_local": "2027-01-15T03:00",
   "arrival_local": "2027-01-15T04:00",
   "duration_minutes": 120,
   "day_offset": 0,
   "journey": 1,
   "warnings": []
  },
  {
   "airline_code": "EK",
   "airline_name": "Emirates",
   "flight_number": "1",
   "origin": {
    "code": "DXB",
    "city": "Dubai",
    "airport": "Dubai International Airport"
   },
   "destination": {
    "code": "LHR",
    "city": "London",
    "airport": "London Heathrow Airport"
   },
   "departure_local": "2027-01-15T07:45",
   "arrival_local": "2027-01-15T11:45",
   "duration_minutes": 480,
   "day_offset": 0,
   "journey": 1,
   "layover": {
    "airport": "DXB",
    "minutes": 225,
    "changes_airport": false
   },
   "warnings": []
  },
  {
   "airline_code": "Q7",
   "flight_number": "2",
   "origin": {
    "code": "LHR",
    "city": "London",
    "airport": "London Heathrow Airport"
   },
   "destination": {
    "code": "DXB",
    "city": "Dubai",
    "airport": "Dubai International Airport"
   },
   "departure_local": "2027-01-29T14:00",
   "arrival_local": "2027-01-30T00:40",
   "duration_minutes": 400,
   "day_offset": 1,
   "journey": 2,
   "warnings": [
    "Unknown airline code Q7. Check it."
   ]
  },
  {
   "airline_code": "EK",
   "airline_name": "Emirates",
   "flight_number": "600",
   "origin": {
    "code": "DXB",
    "city": "Dubai",
    "airport": "Dubai International Airport"
   },
   "destination": {
    "code": "KHI",
    "city": "Karachi",
    "airport": "Jinnah International Airport"
   },
   "departure_local": "2027-01-30T03:00",
   "arrival_local": "2027-01-30T06:00",
   "duration_minutes": 120,
   "day_offset": 0,
   "journey": 2,
   "layover": {
    "airport": "DXB",
    "minutes": 140,
    "changes_airport": false
   },
   "warnings": []
  }
 ],
 "passengers": [
  {
   "title": "Mr",
   "name": "Adam Muhammad Abdulrahman Sampleverylongsurnameforlayout",
   "type": "adult"
  },
  {
   "title": "Mrs",
   "name": "Bella Sample",
   "type": "adult"
  },
  {
   "name": "Dani Sample",
   "type": "infant"
  },
  {
   "title": "Miss",
   "name": "Cara Sample",
   "type": "child"
  }
 ],
 "warnings": []
}
;
