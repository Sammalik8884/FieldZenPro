'use strict';

/**
 * 500+ US Cities, Regional Hubs & High-Homeownership Contractor Suburbs across all 50 US States.
 * Combined with 16 pure FieldZenPro FSM trades = 8,000+ unique Page-1 Maps searches (and 16,000+ with Page 2),
 * enabling 20,000–35,000+ deduplicated US SMB contractor leads without geographic repetition.
 */
const US_FSM_MARKETS = [
  // Texas (46)
  'Dallas, TX', 'Fort Worth, TX', 'Austin, TX', 'Houston, TX', 'San Antonio, TX', 'Plano, TX', 'Arlington, TX',
  'Irving, TX', 'Frisco, TX', 'McKinney, TX', 'Denton, TX', 'Garland, TX', 'Richardson, TX', 'Carrollton, TX',
  'Lewisville, TX', 'Allen, TX', 'Flower Mound, TX', 'Grapevine, TX', 'Mansfield, TX', 'Katy, TX',
  'Sugar Land, TX', 'The Woodlands, TX', 'Pearland, TX', 'League City, TX', 'Pasadena, TX', 'Conroe, TX',
  'Cypress, TX', 'Spring, TX', 'Humble, TX', 'Round Rock, TX', 'Cedar Park, TX', 'Georgetown, TX',
  'San Marcos, TX', 'New Braunfels, TX', 'El Paso, TX', 'Lubbock, TX', 'Amarillo, TX', 'Midland, TX',
  'Odessa, TX', 'Abilene, TX', 'Waco, TX', 'Tyler, TX', 'Longview, TX', 'College Station, TX',
  'Corpus Christi, TX', 'Beaumont, TX',

  // Florida (42)
  'Tampa, FL', 'Orlando, FL', 'Jacksonville, FL', 'Miami, FL', 'Fort Lauderdale, FL', 'West Palm Beach, FL',
  'Boca Raton, FL', 'Pompano Beach, FL', 'Hollywood, FL', 'Coral Springs, FL', 'St. Petersburg, FL',
  'Clearwater, FL', 'Largo, FL', 'Brandon, FL', 'Lakeland, FL', 'Winter Haven, FL', 'Sarasota, FL',
  'Bradenton, FL', 'Venice, FL', 'Fort Myers, FL', 'Cape Coral, FL', 'Naples, FL', 'Port Charlotte, FL',
  'Kissimmee, FL', 'Sanford, FL', 'Winter Park, FL', 'Apopka, FL', 'Clermont, FL', 'Ocala, FL',
  'Gainesville, FL', 'Daytona Beach, FL', 'Port Orange, FL', 'Melbourne, FL', 'Palm Bay, FL', 'Titusville, FL',
  'Port St. Lucie, FL', 'Stuart, FL', 'Vero Beach, FL', 'Tallahassee, FL', 'Pensacola, FL',
  'Fort Walton Beach, FL', 'Panama City, FL',

  // California (46)
  'Sacramento, CA', 'San Diego, CA', 'San Jose, CA', 'Fresno, CA', 'Bakersfield, CA', 'Riverside, CA',
  'Anaheim, CA', 'Irvine, CA', 'Santa Ana, CA', 'Huntington Beach, CA', 'Costa Mesa, CA', 'Fullerton, CA',
  'Orange, CA', 'Mission Viejo, CA', 'San Bernardino, CA', 'Ontario, CA', 'Rancho Cucamonga, CA',
  'Fontana, CA', 'Corona, CA', 'Temecula, CA', 'Murrieta, CA', 'Palm Desert, CA', 'Pasadena, CA',
  'Burbank, CA', 'Glendale, CA', 'Torrance, CA', 'Long Beach, CA', 'Santa Clarita, CA', 'Ventura, CA',
  'Oxnard, CA', 'Thousand Oaks, CA', 'Santa Barbara, CA', 'San Luis Obispo, CA', 'Modesto, CA',
  'Stockton, CA', 'Tracy, CA', 'Roseville, CA', 'Elk Grove, CA', 'Folsom, CA', 'Chico, CA', 'Redding, CA',
  'Santa Rosa, CA', 'Napa, CA', 'Concord, CA', 'Walnut Creek, CA', 'Visalia, CA',

  // Ohio (24)
  'Columbus, OH', 'Cleveland, OH', 'Cincinnati, OH', 'Toledo, OH', 'Akron, OH', 'Dayton, OH',
  'Canton, OH', 'Youngstown, OH', 'Lorain, OH', 'Hamilton, OH', 'Springfield, OH', 'Kettering, OH',
  'Elyria, OH', 'Newark, OH', 'Cuyahoga Falls, OH', 'Dublin, OH', 'Westerville, OH', 'Grove City, OH',
  'Hilliard, OH', 'Mentor, OH', 'Strongsville, OH', 'Westlake, OH', 'Mason, OH', 'Fairfield, OH',

  // North Carolina (24)
  'Charlotte, NC', 'Raleigh, NC', 'Greensboro, NC', 'Durham, NC', 'Winston-Salem, NC', 'Fayetteville, NC',
  'Cary, NC', 'Wilmington, NC', 'High Point, NC', 'Concord, NC', 'Asheville, NC', 'Greenville, NC',
  'Gastonia, NC', 'Jacksonville, NC', 'Apex, NC', 'Huntersville, NC', 'Chapel Hill, NC', 'Burlington, NC',
  'Kannapolis, NC', 'Wake Forest, NC', 'Mooresville, NC', 'Hickory, NC', 'holly Springs, NC', 'Matthews, NC',

  // Pennsylvania (24)
  'Pittsburgh, PA', 'Philadelphia, PA', 'Allentown, PA', 'Reading, PA', 'Erie, PA', 'Scranton, PA',
  'Bethlehem, PA', 'Lancaster, PA', 'Harrisburg, PA', 'York, PA', 'State College, PA', 'Wilkes-Barre, PA',
  'Chester, PA', 'Williamsport, PA', 'Easton, PA', 'Lebanon, PA', 'King of Prussia, PA', 'Bensalem, PA',
  'Abington, PA', 'West Chester, PA', 'Doylestown, PA', 'Cranberry Township, PA', 'Monroeville, PA', 'Bethel Park, PA',

  // Georgia (20)
  'Atlanta, GA', 'Augusta, GA', 'Columbus, GA', 'Macon, GA', 'Savannah, GA', 'Athens, GA',
  'Sandy Springs, GA', 'Roswell, GA', 'Johns Creek, GA', 'Warner Robins, GA', 'Albany, GA',
  'Alpharetta, GA', 'Marietta, GA', 'Valdosta, GA', 'Smyrna, GA', 'Dunwoody, GA', 'Gainesville, GA',
  'Peachtree City, GA', 'Kennesaw, GA', 'Lawrenceville, GA',

  // Illinois (22)
  'Chicago, IL', 'Aurora, IL', 'Naperville, IL', 'Joliet, IL', 'Rockford, IL', 'Springfield, IL',
  'Elgin, IL', 'Peoria, IL', 'Champaign, IL', 'Waukegan, IL', 'Bloomington, IL', 'Evanston, IL',
  'Decatur, IL', 'Schaumburg, IL', 'Bolingbrook, IL', 'Palatine, IL', 'Skokie, IL', 'Des Plaines, IL',
  'Orland Park, IL', 'Tinley Park, IL', 'Oak Lawn, IL', 'Downers Grove, IL',

  // Michigan (20)
  'Grand Rapids, MI', 'Detroit, MI', 'Warren, MI', 'Sterling Heights, MI', 'Ann Arbor, MI', 'Lansing, MI',
  'Flint, MI', 'Dearborn, MI', 'Livonia, MI', 'Troy, MI', 'Westland, MI', 'Farmington Hills, MI',
  'Kalamazoo, MI', 'Wyoming, MI', 'Southfield, MI', 'Rochester Hills, MI', 'Taylor, MI', 'Novi, MI',
  'Royal Oak, MI', 'Traverse City, MI',

  // Arizona (16)
  'Phoenix, AZ', 'Tucson, AZ', 'Mesa, AZ', 'Chandler, AZ', 'Scottsdale, AZ', 'Glendale, AZ',
  'Gilbert, AZ', 'Tempe, AZ', 'Peoria, AZ', 'Surprise, AZ', 'Yuma, AZ', 'Avondale, AZ',
  'Goodyear, AZ', 'Flagstaff, AZ', 'Prescott, AZ', 'Lake Havasu City, AZ',

  // Colorado (18)
  'Denver, CO', 'Colorado Springs, CO', 'Aurora, CO', 'Fort Collins, CO', 'Lakewood, CO', 'Thornton, CO',
  'Arvada, CO', 'Westminster, CO', 'Pueblo, CO', 'Centennial, CO', 'Boulder, CO', 'Greeley, CO',
  'Longmont, CO', 'Loveland, CO', 'Grand Junction, CO', 'Broomfield, CO', 'Castle Rock, CO', 'Parker, CO',

  // Tennessee (16)
  'Nashville, TN', 'Memphis, TN', 'Knoxville, TN', 'Chattanooga, TN', 'Clarksville, TN', 'Murfreesboro, TN',
  'Franklin, TN', 'Jackson, TN', 'Johnson City, TN', 'Bartlett, TN', 'Hendersonville, TN', 'Kingsport, TN',
  'Collierville, TN', 'Smyrna, TN', 'Cleveland, TN', 'Brentwood, TN',

  // Virginia (18)
  'Virginia Beach, VA', 'Norfolk, VA', 'Chesapeake, VA', 'Richmond, VA', 'Newport News, VA', 'Alexandria, VA',
  'Hampton, VA', 'Roanoke, VA', 'Portsmouth, VA', 'Suffolk, VA', 'Lynchburg, VA', 'Harrisonburg, VA',
  'Leesburg, VA', 'Charlottesville, VA', 'Fredericksburg, VA', 'Manassas, VA', 'Fairfax, VA', 'Ashburn, VA',

  // Washington (18)
  'Seattle, WA', 'Spokane, WA', 'Tacoma, WA', 'Vancouver, WA', 'Bellevue, WA', 'Kent, WA',
  'Everett, WA', 'Renton, WA', 'Spokane Valley, WA', 'Federal Way, WA', 'Yakima, WA', 'Bellingham, WA',
  'Kennewick, WA', 'Auburn, WA', 'Pasco, WA', 'Redmond, WA', 'Olympia, WA', 'Kirkland, WA',

  // Indiana (16)
  'Indianapolis, IN', 'Fort Wayne, IN', 'Evansville, IN', 'South Bend, IN', 'Carmel, IN', 'Fishers, IN',
  'Bloomington, IN', 'Hammond, IN', 'Gary, IN', 'Lafayette, IN', 'Muncie, IN', 'Terre Haute, IN',
  'Kokomo, IN', 'Noblesville, IN', 'Greenwood, IN', 'Elkhart, IN',

  // Missouri (14)
  'Kansas City, MO', 'St. Louis, MO', 'Springfield, MO', 'Columbia, MO', 'Independence, MO',
  'Lee\'s Summit, MO', 'O\'Fallon, MO', 'St. Joseph, MO', 'St. Charles, MO', 'Blue Springs, MO',
  'Joplin, MO', 'Chesterfield, MO', 'Jefferson City, MO', 'Cape Girardeau, MO',

  // New York (20)
  'Albany, NY', 'Rochester, NY', 'Syracuse, NY', 'Buffalo, NY', 'Yonkers, NY', 'New Rochelle, NY',
  'Mount Vernon, NY', 'Schenectady, NY', 'Utica, NY', 'White Plains, NY', 'Troy, NY', 'Niagara Falls, NY',
  'Binghamton, NY', 'Poughkeepsie, NY', 'Ithaca, NY', 'Saratoga Springs, NY', 'Hicksville, NY',
  'Huntington, NY', 'Smithtown, NY', 'Babylon, NY',

  // New Jersey (16)
  'Newark, NJ', 'Jersey City, NJ', 'Paterson, NJ', 'Elizabeth, NJ', 'Edison, NJ', 'Woodbridge, NJ',
  'Lakewood, NJ', 'Toms River, NJ', 'Hamilton, NJ', 'Trenton, NJ', 'Clifton, NJ', 'Cherry Hill, NJ',
  'Brick, NJ', 'Camden, NJ', 'wayne, NJ', 'Morristown, NJ',

  // Massachusetts (16)
  'Worcester, MA', 'Boston, MA', 'Springfield, MA', 'Cambridge, MA', 'Lowell, MA', 'Brockton, MA',
  'Quincy, MA', 'Lynn, MA', 'New Bedford, MA', 'Fall River, MA', 'Newton, MA', 'Framingham, MA',
  'Waltham, MA', 'Haverhill, MA', 'Plymouth, MA', 'Peabody, MA',

  // Wisconsin (14)
  'Milwaukee, WI', 'Madison, WI', 'Green Bay, WI', 'Kenosha, WI', 'Racine, WI', 'Appleton, WI',
  'Waukesha, WI', 'Eau Claire, WI', 'Oshkosh, WI', 'Janesville, WI', 'West Allis, WI', 'La Crosse, WI',
  'Sheboygan, WI', 'Brookfield, WI',

  // Minnesota (14)
  'Minneapolis, MN', 'St. Paul, MN', 'Rochester, MN', 'Duluth, MN', 'Bloomington, MN', 'Brooklyn Park, MN',
  'Plymouth, MN', 'Maple Grove, MN', 'Woodbury, MN', 'St. Cloud, MN', 'Eagan, MN', 'Eden Prairie, MN',
  'Burnsville, MN', 'Lakeville, MN',

  // South Carolina (12)
  'Charleston, SC', 'Columbia, SC', 'North Charleston, SC', 'Mount Pleasant, SC', 'Rock Hill, SC',
  'Greenville, SC', 'Summerville, SC', 'Goose Creek, SC', 'Hilton Head Island, SC', 'Spartanburg, SC',
  'Myrtle Beach, SC', 'Florence, SC',

  // Alabama (12)
  'Birmingham, AL', 'Huntsville, AL', 'Montgomery, AL', 'Mobile, AL', 'Tuscaloosa, AL', 'Hoover, AL',
  'Dothan, AL', 'Auburn, AL', 'Decatur, AL', 'Madison, AL', 'Florence, AL', 'Gadsden, AL',

  // Maryland & DC (12)
  'Baltimore, MD', 'Frederick, MD', 'Rockville, MD', 'Gaithersburg, MD', 'Bowie, MD', 'Hagerstown, MD',
  'Annapolis, MD', 'Salisbury, MD', 'Columbia, MD', 'Towson, MD', 'Silver Spring, MD', 'Washington, DC',

  // Oregon (10)
  'Portland, OR', 'Salem, OR', 'Eugene, OR', 'Gresham, OR', 'Hillsboro, OR', 'Beaverton, OR',
  'Bend, OR', 'Medford, OR', 'Springfield, OR', 'Corvallis, OR',

  // Oklahoma (10)
  'Oklahoma City, OK', 'Tulsa, OK', 'Norman, OK', 'Broken Arrow, OK', 'Edmond, OK', 'Lawton, OK',
  'Moore, OK', 'Midwest City, OK', 'Enid, OK', 'Stillwater, OK',

  // Utah (10)
  'Salt Lake City, UT', 'West Valley City, UT', 'Provo, UT', 'West Jordan, UT', 'Orem, UT',
  'Sandy, UT', 'Ogden, UT', 'St. George, UT', 'Layton, UT', 'Lehi, UT',

  // Connecticut (10)
  'Hartford, CT', 'Bridgeport, CT', 'New Haven, CT', 'Stamford, CT', 'Waterbury, CT', 'Norwalk, CT',
  'Danbury, CT', 'New Britain, CT', 'Milford, CT', 'Fairfield, CT',

  // Kentucky (8)
  'Louisville, KY', 'Lexington, KY', 'Bowling Green, KY', 'Owensboro, KY', 'Covington, KY',
  'Richmond, KY', 'Georgetown, KY', 'Florence, KY',

  // Louisiana (8)
  'New Orleans, LA', 'Baton Rouge, LA', 'Shreveport, LA', 'Lafayette, LA', 'Lake Charles, LA',
  'Kenner, LA', 'Bossier City, LA', 'Monroe, LA',

  // Iowa (8)
  'Des Moines, IA', 'Cedar Rapids, IA', 'Davenport, IA', 'Sioux City, IA', 'Iowa City, IA',
  'Waterloo, IA', 'Ames, IA', 'West Des Moines, IA',

  // Kansas (8)
  'Wichita, KS', 'Overland Park, KS', 'Kansas City, KS', 'Olathe, KS', 'Topeka, KS',
  'Lawrence, KS', 'Shawnee, KS', 'Manhattan, KS',

  // Nevada (6)
  'Las Vegas, NV', 'Henderson, NV', 'Reno, NV', 'North Las Vegas, NV', 'Sparks, NV', 'Carson City, NV',

  // Arkansas (8)
  'Little Rock, AR', 'Fayetteville, AR', 'Fort Smith, AR', 'Springdale, AR', 'Jonesboro, AR',
  'North Little Rock, AR', 'Conway, AR', 'Rogers, AR',

  // Nebraska (6)
  'Omaha, NE', 'Lincoln, NE', 'Bellevue, NE', 'Grand Island, NE', 'Kearney, NE', 'Fremont, NE',

  // Idaho (6)
  'Boise, ID', 'Meridian, ID', 'Nampa, ID', 'Idaho Falls, ID', 'Caldwell, ID', 'Coeur d\'Alene, ID',

  // Mississippi (6)
  'Jackson, MS', 'Gulfport, MS', 'Southaven, MS', 'Biloxi, MS', 'Hattiesburg, MS', 'Tupelo, MS',

  // New Mexico (5)
  'Albuquerque, NM', 'Las Cruces, NM', 'Rio Rancho, NM', 'Santa Fe, NM', 'Roswell, NM',

  // New Hampshire, Maine, Rhode Island, Vermont, Delaware (20)
  'Manchester, NH', 'Nashua, NH', 'Concord, NH', 'Derry, NH', 'Dover, NH', 'Portsmouth, NH',
  'Portland, ME', 'Lewiston, ME', 'Bangor, ME', 'South Portland, ME', 'Auburn, ME',
  'Providence, RI', 'Warwick, RI', 'Cranston, RI', 'Pawtucket, RI',
  'Burlington, VT', 'South Burlington, VT',
  'Wilmington, DE', 'Dover, DE', 'Newark, DE',

  // Montana, North Dakota, South Dakota, Wyoming, West Virginia, Alaska, Hawaii (25)
  'Billings, MT', 'Missoula, MT', 'Great Falls, MT', 'Bozeman, MT', 'Helena, MT',
  'Fargo, ND', 'Bismarck, ND', 'Grand Forks, ND', 'Minot, ND',
  'Sioux Falls, SD', 'Rapid City, SD', 'Aberdeen, SD',
  'Cheyenne, WY', 'Casper, WY', 'Laramie, WY',
  'Charleston, WV', 'Huntington, WV', 'Morgantown, WV', 'Parkersburg, WV', 'Wheeling, WV',
  'Anchorage, AK', 'Fairbanks, AK',
  'Honolulu, HI', 'Kahului, HI', 'Kailua, HI'
];

// 16 High-Fit FieldZenPro FSM Van/Truck Trades
const US_FSM_TRADES = [
  'HVAC contractor',
  'air conditioning repair service',
  'heating and furnace repair',
  'plumber',
  'drain and sewer cleaning',
  'septic system service',
  'water heater repair',
  'electrician',
  'generator installation and repair',
  'commercial refrigeration repair',
  'garage door repair service',
  'appliance repair service',
  'small engine lawn mower repair',
  'locksmith service',
  'pest control service',
  'irrigation and sprinkler repair'
];

module.exports = { US_FSM_MARKETS, US_FSM_TRADES };
