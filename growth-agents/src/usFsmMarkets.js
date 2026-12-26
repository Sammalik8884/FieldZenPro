'use strict';

/**
 * 960+ US Cities, Regional Hubs & High-Homeownership Contractor Suburbs across all 50 US States.
 * Combined with 20 pure FieldZenPro FSM trades = 19,200+ unique Page-1 Google Maps searches
 * (and 38,400+ with Page 2), yielding 20,000–35,000+ deduplicated US SMB contractor leads.
 */
const US_FSM_MARKETS = [
  // Texas (76)
  'Dallas, TX', 'Fort Worth, TX', 'Austin, TX', 'Houston, TX', 'San Antonio, TX', 'Plano, TX', 'Arlington, TX',
  'Irving, TX', 'Frisco, TX', 'McKinney, TX', 'Denton, TX', 'Garland, TX', 'Richardson, TX', 'Carrollton, TX',
  'Lewisville, TX', 'Allen, TX', 'Flower Mound, TX', 'Grapevine, TX', 'Mansfield, TX', 'Katy, TX',
  'Sugar Land, TX', 'The Woodlands, TX', 'Pearland, TX', 'League City, TX', 'Pasadena, TX', 'Conroe, TX',
  'Cypress, TX', 'Spring, TX', 'Humble, TX', 'Round Rock, TX', 'Cedar Park, TX', 'Georgetown, TX',
  'San Marcos, TX', 'New Braunfels, TX', 'El Paso, TX', 'Lubbock, TX', 'Amarillo, TX', 'Midland, TX',
  'Odessa, TX', 'Abilene, TX', 'Waco, TX', 'Tyler, TX', 'Longview, TX', 'College Station, TX',
  'Corpus Christi, TX', 'Beaumont, TX', 'Killeen, TX', 'Temple, TX', 'Bryan, TX', 'McAllen, TX',
  'Brownsville, TX', 'Harlingen, TX', 'Laredo, TX', 'Victoria, TX', 'Wichita Falls, TX', 'San Angelo, TX',
  'Texarkana, TX', 'Sherman, TX', 'Rockwall, TX', 'Rowlett, TX', 'Mesquite, TX', 'Grand Prairie, TX',
  'Euless, TX', 'Bedford, TX', 'Hurst, TX', 'Keller, TX', 'Southlake, TX', 'Burleson, TX', 'Weatherford, TX',
  'Cleburne, TX', 'Waxahachie, TX', 'Pflugerville, TX', 'Kyle, TX', 'Boerne, TX', 'Schertz, TX', 'Baytown, TX',

  // Florida (66)
  'Tampa, FL', 'Orlando, FL', 'Jacksonville, FL', 'Miami, FL', 'Fort Lauderdale, FL', 'West Palm Beach, FL',
  'Boca Raton, FL', 'Pompano Beach, FL', 'Hollywood, FL', 'Coral Springs, FL', 'St. Petersburg, FL',
  'Clearwater, FL', 'Largo, FL', 'Brandon, FL', 'Lakeland, FL', 'Winter Haven, FL', 'Sarasota, FL',
  'Bradenton, FL', 'Venice, FL', 'Fort Myers, FL', 'Cape Coral, FL', 'Naples, FL', 'Port Charlotte, FL',
  'Kissimmee, FL', 'Sanford, FL', 'Winter Park, FL', 'Apopka, FL', 'Clermont, FL', 'Ocala, FL',
  'Gainesville, FL', 'Daytona Beach, FL', 'Port Orange, FL', 'Melbourne, FL', 'Palm Bay, FL', 'Titusville, FL',
  'Port St. Lucie, FL', 'Stuart, FL', 'Vero Beach, FL', 'Tallahassee, FL', 'Pensacola, FL',
  'Fort Walton Beach, FL', 'Panama City, FL', 'Destin, FL', 'St. Augustine, FL', 'Palm Coast, FL',
  'Ormond Beach, FL', 'Deltona, FL', 'DeLand, FL', 'Oviedo, FL', 'Altamonte Springs, FL', 'Wesley Chapel, FL',
  'New Port Richey, FL', 'Spring Hill, FL', 'Plant City, FL', 'Riverview, FL', 'Palm Harbor, FL',
  'Dunedin, FL', 'Bonita Springs, FL', 'Estero, FL', 'Jupiter, FL', 'Palm Beach Gardens, FL',
  'Boynton Beach, FL', 'Delray Beach, FL', 'Wellington, FL', 'Sunrise, FL', 'Plantation, FL',

  // California (72)
  'Sacramento, CA', 'San Diego, CA', 'San Jose, CA', 'Fresno, CA', 'Bakersfield, CA', 'Riverside, CA',
  'Anaheim, CA', 'Irvine, CA', 'Santa Ana, CA', 'Huntington Beach, CA', 'Costa Mesa, CA', 'Fullerton, CA',
  'Orange, CA', 'Mission Viejo, CA', 'San Bernardino, CA', 'Ontario, CA', 'Rancho Cucamonga, CA',
  'Fontana, CA', 'Corona, CA', 'Temecula, CA', 'Murrieta, CA', 'Palm Desert, CA', 'Pasadena, CA',
  'Burbank, CA', 'Glendale, CA', 'Torrance, CA', 'Long Beach, CA', 'Santa Clarita, CA', 'Ventura, CA',
  'Oxnard, CA', 'Thousand Oaks, CA', 'Santa Barbara, CA', 'San Luis Obispo, CA', 'Modesto, CA',
  'Stockton, CA', 'Tracy, CA', 'Roseville, CA', 'Elk Grove, CA', 'Folsom, CA', 'Chico, CA', 'Redding, CA',
  'Santa Rosa, CA', 'Napa, CA', 'Concord, CA', 'Walnut Creek, CA', 'Visalia, CA', 'Los Angeles, CA',
  'San Francisco, CA', 'Oakland, CA', 'Fremont, CA', 'Hayward, CA', 'Sunnyvale, CA', 'Santa Clara, CA',
  'San Mateo, CA', 'Redwood City, CA', 'Pleasanton, CA', 'Livermore, CA', 'San Ramon, CA', 'Vacaville, CA',
  'Fairfield, CA', 'Vallejo, CA', 'Salinas, CA', 'Monterey, CA', 'Santa Cruz, CA', 'Merced, CA',
  'Turlock, CA', 'Clovis, CA', 'Escondido, CA', 'Carlsbad, CA', 'Oceanside, CA', 'Vista, CA', 'El Cajon, CA',

  // Ohio (36)
  'Columbus, OH', 'Cleveland, OH', 'Cincinnati, OH', 'Toledo, OH', 'Akron, OH', 'Dayton, OH',
  'Canton, OH', 'Youngstown, OH', 'Lorain, OH', 'Hamilton, OH', 'Springfield, OH', 'Kettering, OH',
  'Elyria, OH', 'Newark, OH', 'Cuyahoga Falls, OH', 'Dublin, OH', 'Westerville, OH', 'Grove City, OH',
  'Hilliard, OH', 'Mentor, OH', 'Strongsville, OH', 'Westlake, OH', 'Mason, OH', 'Fairfield, OH',
  'Findlay, OH', 'Lancaster, OH', 'Delaware, OH', 'Reynoldsburg, OH', 'Gahanna, OH', 'Pickerington, OH',
  'Beavercreek, OH', 'Huber Heights, OH', 'Middletown, OH', 'West Chester, OH', 'Medina, OH', 'Wooster, OH',

  // North Carolina (34)
  'Charlotte, NC', 'Raleigh, NC', 'Greensboro, NC', 'Durham, NC', 'Winston-Salem, NC', 'Fayetteville, NC',
  'Cary, NC', 'Wilmington, NC', 'High Point, NC', 'Concord, NC', 'Asheville, NC', 'Greenville, NC',
  'Gastonia, NC', 'Jacksonville, NC', 'Apex, NC', 'Huntersville, NC', 'Chapel Hill, NC', 'Burlington, NC',
  'Kannapolis, NC', 'Wake Forest, NC', 'Mooresville, NC', 'Hickory, NC', 'Holly Springs, NC', 'Matthews, NC',
  'Cornelius, NC', 'Monroe, NC', 'Salisbury, NC', 'Statesville, NC', 'Sanford, NC', 'New Bern, NC',
  'Goldsboro, NC', 'Rocky Mount, NC', 'Wilson, NC', 'Fuquay-Varina, NC',

  // Pennsylvania (36)
  'Pittsburgh, PA', 'Philadelphia, PA', 'Allentown, PA', 'Reading, PA', 'Erie, PA', 'Scranton, PA',
  'Bethlehem, PA', 'Lancaster, PA', 'Harrisburg, PA', 'York, PA', 'State College, PA', 'Wilkes-Barre, PA',
  'Chester, PA', 'Williamsport, PA', 'Easton, PA', 'Lebanon, PA', 'King of Prussia, PA', 'Bensalem, PA',
  'Abington, PA', 'West Chester, PA', 'Doylestown, PA', 'Cranberry Township, PA', 'Monroeville, PA', 'Bethel Park, PA',
  'Altoona, PA', 'Johnstown, PA', 'Butler, PA', 'Greensburg, PA', 'Washington, PA', 'Carlisle, PA',
  'Chambersburg, PA', 'Hanover, PA', 'Pottstown, PA', 'Norristown, PA', 'Media, PA', 'Warrington, PA',

  // Georgia (30)
  'Atlanta, GA', 'Augusta, GA', 'Columbus, GA', 'Macon, GA', 'Savannah, GA', 'Athens, GA',
  'Sandy Springs, GA', 'Roswell, GA', 'Johns Creek, GA', 'Warner Robins, GA', 'Albany, GA',
  'Alpharetta, GA', 'Marietta, GA', 'Valdosta, GA', 'Smyrna, GA', 'Dunwoody, GA', 'Gainesville, GA',
  'Peachtree City, GA', 'Kennesaw, GA', 'Lawrenceville, GA', 'Duluth, GA', 'Suwanee, GA', 'Buford, GA',
  'Cumming, GA', 'Woodstock, GA', 'Canton, GA', 'Cartersville, GA', 'Rome, GA', 'Newnan, GA', 'McDonough, GA',

  // Illinois (34)
  'Chicago, IL', 'Aurora, IL', 'Naperville, IL', 'Joliet, IL', 'Rockford, IL', 'Springfield, IL',
  'Elgin, IL', 'Peoria, IL', 'Champaign, IL', 'Waukegan, IL', 'Bloomington, IL', 'Evanston, IL',
  'Decatur, IL', 'Schaumburg, IL', 'Bolingbrook, IL', 'Palatine, IL', 'Skokie, IL', 'Des Plaines, IL',
  'Orland Park, IL', 'Tinley Park, IL', 'Oak Lawn, IL', 'Downers Grove, IL', 'Arlington Heights, IL',
  'Mount Prospect, IL', 'Wheaton, IL', 'Lombard, IL', 'Elmhurst, IL', 'Glenview, IL', 'Buffalo Grove, IL',
  'Crystal Lake, IL', 'Plainfield, IL', 'Oswego, IL', 'St. Charles, IL', 'Belleville, IL',

  // Michigan (30)
  'Grand Rapids, MI', 'Detroit, MI', 'Warren, MI', 'Sterling Heights, MI', 'Ann Arbor, MI', 'Lansing, MI',
  'Flint, MI', 'Dearborn, MI', 'Livonia, MI', 'Troy, MI', 'Westland, MI', 'Farmington Hills, MI',
  'Kalamazoo, MI', 'Wyoming, MI', 'Southfield, MI', 'Rochester Hills, MI', 'Taylor, MI', 'Novi, MI',
  'Royal Oak, MI', 'Traverse City, MI', 'Saginaw, MI', 'Midland, MI', 'Bay City, MI', 'Muskegon, MI',
  'Holland, MI', 'Portage, MI', 'Battle Creek, MI', 'Jackson, MI', 'Brighton, MI', 'Canton, MI',

  // New York (32)
  'Albany, NY', 'Rochester, NY', 'Syracuse, NY', 'Buffalo, NY', 'Yonkers, NY', 'New Rochelle, NY',
  'Mount Vernon, NY', 'Schenectady, NY', 'Utica, NY', 'White Plains, NY', 'Troy, NY', 'Niagara Falls, NY',
  'Binghamton, NY', 'Poughkeepsie, NY', 'Ithaca, NY', 'Saratoga Springs, NY', 'Hicksville, NY',
  'Huntington, NY', 'Smithtown, NY', 'Babylon, NY', 'Hempstead, NY', 'Freeport, NY', 'Levittown, NY',
  'Massapequa, NY', 'Islip, NY', 'Brookhaven, NY', 'Riverhead, NY', 'Newburgh, NY', 'Middletown, NY',
  'Kingston, NY', 'Watertown, NY', 'Amherst, NY',

  // New Jersey (26)
  'Newark, NJ', 'Jersey City, NJ', 'Paterson, NJ', 'Elizabeth, NJ', 'Edison, NJ', 'Woodbridge, NJ',
  'Lakewood, NJ', 'Toms River, NJ', 'Hamilton, NJ', 'Trenton, NJ', 'Clifton, NJ', 'Cherry Hill, NJ',
  'Brick, NJ', 'Camden, NJ', 'Wayne, NJ', 'Morristown, NJ', 'Parsippany, NJ', 'Hackensack, NJ',
  'Paramus, NJ', 'Middletown, NJ', 'Freehold, NJ', 'Princeton, NJ', 'New Brunswick, NJ', 'Bridgewater, NJ',
  'Vineland, NJ', 'Mount Laurel, NJ',

  // Virginia (26)
  'Virginia Beach, VA', 'Norfolk, VA', 'Chesapeake, VA', 'Richmond, VA', 'Newport News, VA', 'Alexandria, VA',
  'Hampton, VA', 'Roanoke, VA', 'Portsmouth, VA', 'Suffolk, VA', 'Lynchburg, VA', 'Harrisonburg, VA',
  'Leesburg, VA', 'Charlottesville, VA', 'Fredericksburg, VA', 'Manassas, VA', 'Fairfax, VA', 'Ashburn, VA',
  'Sterling, VA', 'Herndon, VA', 'Reston, VA', 'McLean, VA', 'Woodbridge, VA', 'Stafford, VA',
  'Winchester, VA', 'Midlothian, VA',

  // Washington (26)
  'Seattle, WA', 'Spokane, WA', 'Tacoma, WA', 'Vancouver, WA', 'Bellevue, WA', 'Kent, WA',
  'Everett, WA', 'Renton, WA', 'Spokane Valley, WA', 'Federal Way, WA', 'Yakima, WA', 'Bellingham, WA',
  'Kennewick, WA', 'Auburn, WA', 'Pasco, WA', 'Redmond, WA', 'Olympia, WA', 'Kirkland, WA',
  'Richland, WA', 'Puyallup, WA', 'Lakewood, WA', 'Lynnwood, WA', 'Bothell, WA', 'Issaquah, WA',
  'Wenatchee, WA', 'Mount Vernon, WA',

  // Arizona (22)
  'Phoenix, AZ', 'Tucson, AZ', 'Mesa, AZ', 'Chandler, AZ', 'Scottsdale, AZ', 'Glendale, AZ',
  'Gilbert, AZ', 'Tempe, AZ', 'Peoria, AZ', 'Surprise, AZ', 'Yuma, AZ', 'Avondale, AZ',
  'Goodyear, AZ', 'Flagstaff, AZ', 'Prescott, AZ', 'Lake Havasu City, AZ', 'Buckeye, AZ',
  'Casa Grande, AZ', 'Maricopa, AZ', 'Queen Creek, AZ', 'Prescott Valley, AZ', 'Sierra Vista, AZ',

  // Colorado (24)
  'Denver, CO', 'Colorado Springs, CO', 'Aurora, CO', 'Fort Collins, CO', 'Lakewood, CO', 'Thornton, CO',
  'Arvada, CO', 'Westminster, CO', 'Pueblo, CO', 'Centennial, CO', 'Boulder, CO', 'Greeley, CO',
  'Longmont, CO', 'Loveland, CO', 'Grand Junction, CO', 'Broomfield, CO', 'Castle Rock, CO', 'Parker, CO',
  'Littleton, CO', 'Highlands Ranch, CO', 'Commerce City, CO', 'Brighton, CO', 'Golden, CO', 'Montrose, CO',

  // Tennessee (24)
  'Nashville, TN', 'Memphis, TN', 'Knoxville, TN', 'Chattanooga, TN', 'Clarksville, TN', 'Murfreesboro, TN',
  'Franklin, TN', 'Jackson, TN', 'Johnson City, TN', 'Bartlett, TN', 'Hendersonville, TN', 'Kingsport, TN',
  'Collierville, TN', 'Smyrna, TN', 'Cleveland, TN', 'Brentwood, TN', 'Spring Hill, TN', 'Gallatin, TN',
  'Lebanon, TN', 'Mount Juliet, TN', 'Cookeville, TN', 'Columbia, TN', 'Maryville, TN', 'Oak Ridge, TN',

  // Indiana (22)
  'Indianapolis, IN', 'Fort Wayne, IN', 'Evansville, IN', 'South Bend, IN', 'Carmel, IN', 'Fishers, IN',
  'Bloomington, IN', 'Hammond, IN', 'Gary, IN', 'Lafayette, IN', 'Muncie, IN', 'Terre Haute, IN',
  'Kokomo, IN', 'Noblesville, IN', 'Greenwood, IN', 'Elkhart, IN', 'Mishawaka, IN', 'Lawrence, IN',
  'jeffersonville, IN', 'Columbus, IN', 'new Albany, IN', 'Valparaiso, IN',

  // Massachusetts (24)
  'Worcester, MA', 'Boston, MA', 'Springfield, MA', 'Cambridge, MA', 'Lowell, MA', 'Brockton, MA',
  'Quincy, MA', 'Lynn, MA', 'New Bedford, MA', 'Fall River, MA', 'Newton, MA', 'Framingham, MA',
  'Waltham, MA', 'Haverhill, MA', 'Plymouth, MA', 'Peabody, MA', 'Medford, MA', 'Taunton, MA',
  'Chicopee, MA', 'Weymouth, MA', 'Billerica, MA', 'Burlington, MA', 'Woburn, MA', 'Barnstable, MA',

  // Missouri (20)
  'Kansas City, MO', 'St. Louis, MO', 'Springfield, MO', 'Columbia, MO', 'Independence, MO',
  'Lee\'s Summit, MO', 'O\'Fallon, MO', 'St. Joseph, MO', 'St. Charles, MO', 'Blue Springs, MO',
  'Joplin, MO', 'Chesterfield, MO', 'Jefferson City, MO', 'Cape Girardeau, MO', 'Florissant, MO',
  'St. Peters, MO', 'Wentzville, MO', 'Ballwin, MO', 'Kirkwood, MO', 'Liberty, MO',

  // Wisconsin (20)
  'Milwaukee, WI', 'Madison, WI', 'Green Bay, WI', 'Kenosha, WI', 'Racine, WI', 'Appleton, WI',
  'Waukesha, WI', 'Eau Claire, WI', 'Oshkosh, WI', 'Janesville, WI', 'West Allis, WI', 'La Crosse, WI',
  'Sheboygan, WI', 'Brookfield, WI', 'Wausau, WI', 'Fond du Lac, WI', 'New Berlin, WI', 'Beloit, WI',
  'Oak Creek, WI', 'Sun Prairie, WI',

  // Minnesota (20)
  'Minneapolis, MN', 'St. Paul, MN', 'Rochester, MN', 'Duluth, MN', 'Bloomington, MN', 'Brooklyn Park, MN',
  'Plymouth, MN', 'Maple Grove, MN', 'Woodbury, MN', 'St. Cloud, MN', 'Eagan, MN', 'Eden Prairie, MN',
  'Burnsville, MN', 'Lakeville, MN', 'Blaine, MN', 'Coon Rapids, MN', 'Minnetonka, MN', 'Edina, MN',
  'Mankato, MN', 'Moorhead, MN',

  // South Carolina (18)
  'Charleston, SC', 'Columbia, SC', 'North Charleston, SC', 'Mount Pleasant, SC', 'Rock Hill, SC',
  'Greenville, SC', 'Summerville, SC', 'Goose Creek, SC', 'Hilton Head Island, SC', 'Spartanburg, SC',
  'Myrtle Beach, SC', 'Florence, SC', 'Sumter, SC', 'Greer, SC', 'Aiken, SC', 'Anderson, SC',
  'Bluffton, SC', 'Lexington, SC',

  // Alabama (16)
  'Birmingham, AL', 'Huntsville, AL', 'Montgomery, AL', 'Mobile, AL', 'Tuscaloosa, AL', 'Hoover, AL',
  'Dothan, AL', 'Auburn, AL', 'Decatur, AL', 'Madison, AL', 'Florence, AL', 'Gadsden, AL',
  'Prattville, AL', 'Phenix City, AL', 'Vestavia Hills, AL', 'Alabaster, AL',

  // Maryland & DC (18)
  'Baltimore, MD', 'Frederick, MD', 'Rockville, MD', 'Gaithersburg, MD', 'Bowie, MD', 'Hagerstown, MD',
  'Annapolis, MD', 'Salisbury, MD', 'Columbia, MD', 'Towson, MD', 'Silver Spring, MD', 'Washington, DC',
  'Bethesda, MD', 'Germantown, MD', 'Waldorf, MD', 'Ellicott City, MD', 'Bel Air, MD', 'Westminster, MD',

  // Oregon (16)
  'Portland, OR', 'Salem, OR', 'Eugene, OR', 'Gresham, OR', 'Hillsboro, OR', 'Beaverton, OR',
  'Bend, OR', 'Medford, OR', 'Springfield, OR', 'Corvallis, OR', 'Albany, OR', 'Tigard, OR',
  'Lake Oswego, OR', 'Keizer, OR', 'Grants Pass, OR', 'Oregon City, OR',

  // Oklahoma (14)
  'Oklahoma City, OK', 'Tulsa, OK', 'Norman, OK', 'Broken Arrow, OK', 'Edmond, OK', 'Lawton, OK',
  'Moore, OK', 'Midwest City, OK', 'Enid, OK', 'Stillwater, OK', 'Muskogee, OK', 'Bartlesville, OK',
  'Owasso, OK', 'Bixby, OK',

  // Utah (16)
  'Salt Lake City, UT', 'West Valley City, UT', 'Provo, UT', 'West Jordan, UT', 'Orem, UT',
  'Sandy, UT', 'Ogden, UT', 'St. George, UT', 'Layton, UT', 'Lehi, UT', 'South Jordan, UT',
  'Millcreek, UT', 'Taylorsville, UT', 'Logan, UT', 'Murray, UT', 'Draper, UT',

  // Connecticut (16)
  'Hartford, CT', 'Bridgeport, CT', 'New Haven, CT', 'Stamford, CT', 'Waterbury, CT', 'Norwalk, CT',
  'Danbury, CT', 'New Britain, CT', 'Milford, CT', 'Fairfield, CT', 'West Hartford, CT', 'Greenwich, CT',
  'Hamden, CT', 'Meriden, CT', 'Bristol, CT', 'Manchester, CT',

  // Kentucky (14)
  'Louisville, KY', 'Lexington, KY', 'Bowling Green, KY', 'Owensboro, KY', 'Covington, KY',
  'Richmond, KY', 'Georgetown, KY', 'Florence, KY', 'Elizabethtown, KY', 'Nicholasville, KY',
  'Hopkinsville, KY', 'Frankfort, KY', 'Henderson, KY', 'Paducah, KY',

  // Louisiana (14)
  'New Orleans, LA', 'Baton Rouge, LA', 'Shreveport, LA', 'Lafayette, LA', 'Lake Charles, LA',
  'Kenner, LA', 'Bossier City, LA', 'Monroe, LA', 'Alexandria, LA', 'Houma, LA',
  'Metairie, LA', 'Slidell, LA', 'Mandeville, LA', 'Covington, LA',

  // Iowa (14)
  'Des Moines, IA', 'Cedar Rapids, IA', 'Davenport, IA', 'Sioux City, IA', 'Iowa City, IA',
  'Waterloo, IA', 'Ames, IA', 'West Des Moines, IA', 'Council Bluffs, IA', 'Dubuque, IA',
  'Ankeny, IA', 'Urbandale, IA', 'Cedar Falls, IA', 'Marion, IA',

  // Kansas (12)
  'Wichita, KS', 'Overland Park, KS', 'Kansas City, KS', 'Olathe, KS', 'Topeka, KS',
  'Lawrence, KS', 'Shawnee, KS', 'Manhattan, KS', 'Lenexa, KS', 'Salina, KS',
  'Hutchinson, KS', 'Leavenworth, KS',

  // Nevada (10)
  'Las Vegas, NV', 'Henderson, NV', 'Reno, NV', 'North Las Vegas, NV', 'Sparks, NV', 'Carson City, NV',
  'Summerlin, NV', 'Spring Valley, NV', 'Paradise, NV', 'Elko, NV',

  // Arkansas (12)
  'Little Rock, AR', 'Fayetteville, AR', 'Fort Smith, AR', 'Springdale, AR', 'Jonesboro, AR',
  'North Little Rock, AR', 'Conway, AR', 'Rogers, AR', 'Bentonville, AR', 'Pine Bluff, AR',
  'Hot Springs, AR', 'Sherwood, AR',

  // Nebraska (10)
  'Omaha, NE', 'Lincoln, NE', 'Bellevue, NE', 'Grand Island, NE', 'Kearney, NE', 'Fremont, NE',
  'Hastings, NE', 'Norfolk, NE', 'Papillion, NE', 'North Platte, NE',

  // Idaho (10)
  'Boise, ID', 'Meridian, ID', 'Nampa, ID', 'Idaho Falls, ID', 'Caldwell, ID', 'Coeur d\'Alene, ID',
  'Pocatello, ID', 'Twin Falls, ID', 'Post Falls, ID', 'Lewiston, ID',

  // Mississippi (10)
  'Jackson, MS', 'Gulfport, MS', 'Southaven, MS', 'Biloxi, MS', 'Hattiesburg, MS', 'Tupelo, MS',
  'Olive Branch, MS', 'Meridian, MS', 'Madison, MS', 'Pearl, MS',

  // New Mexico (8)
  'Albuquerque, NM', 'Las Cruces, NM', 'Rio Rancho, NM', 'Santa Fe, NM', 'Roswell, NM',
  'Farmington, NM', 'Clovis, NM', 'Hobbs, NM',

  // New Hampshire, Maine, Rhode Island, Vermont, Delaware (28)
  'Manchester, NH', 'Nashua, NH', 'Concord, NH', 'Derry, NH', 'Dover, NH', 'Portsmouth, NH',
  'Rochester, NH', 'Salem, NH', 'Merrimack, NH', 'Londonderry, NH',
  'Portland, ME', 'Lewiston, ME', 'Bangor, ME', 'South Portland, ME', 'Auburn, ME', 'Biddeford, ME', 'Augusta, ME',
  'Providence, RI', 'Warwick, RI', 'Cranston, RI', 'Pawtucket, RI', 'East Providence, RI',
  'Burlington, VT', 'South Burlington, VT', 'Rutland, VT',
  'Wilmington, DE', 'Dover, DE', 'Newark, DE', 'Middletown, DE',

  // Montana, North Dakota, South Dakota, Wyoming, West Virginia, Alaska, Hawaii (32)
  'Billings, MT', 'Missoula, MT', 'Great Falls, MT', 'Bozeman, MT', 'Helena, MT', 'Kalispell, MT', 'Butte, MT',
  'Fargo, ND', 'Bismarck, ND', 'Grand Forks, ND', 'Minot, ND', 'West Fargo, ND',
  'Sioux Falls, SD', 'Rapid City, SD', 'Aberdeen, SD', 'Brookings, SD', 'Watertown, SD',
  'Cheyenne, WY', 'Casper, WY', 'Laramie, WY', 'Gillette, WY', 'Sheridan, WY',
  'Charleston, WV', 'Huntington, WV', 'Morgantown, WV', 'Parkersburg, WV', 'Wheeling, WV', 'Martinsburg, WV',
  'Anchorage, AK', 'Fairbanks, AK', 'Juneau, AK',
  'Honolulu, HI', 'Kahului, HI', 'Kailua, HI', 'Hilo, HI'
];

// 20 High-Fit FieldZenPro FSM Van/Truck Trades
const US_FSM_TRADES = [
  'HVAC contractor',
  'air conditioning repair service',
  'heating and furnace repair',
  'heat pump installation and repair',
  'commercial refrigeration repair',
  'plumber',
  'drain and sewer cleaning',
  'septic tank service',
  'water heater repair',
  'well pump repair service',
  'electrician',
  'generator installation and repair',
  'garage door repair service',
  'appliance repair service',
  'small engine lawn mower repair',
  'locksmith service',
  'pest control service',
  'irrigation and sprinkler repair',
  'handyman home repair service',
  'chimney sweep and fireplace repair'
];

module.exports = { US_FSM_MARKETS, US_FSM_TRADES };
