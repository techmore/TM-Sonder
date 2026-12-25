    let items = [];
    let lists = [];
    let selectedListID = null;
    let listsPageOpen = false;
    let listFollowInProgress = false;
    let readingState = { queue: [], records: [] };
    const readingByID = new Map();
    const BOOKMARK_SORT_KEY = "sonder-bookmarks-sort-v1";
    const BOOKMARK_SORT_MODES = ["oldest", "newest", "title", "author", "manual"];
    let bookmarksSort = "oldest";
    try {
      const savedSort = localStorage.getItem(BOOKMARK_SORT_KEY);
      if (BOOKMARK_SORT_MODES.includes(savedSort)) bookmarksSort = savedSort;
    } catch (_) { /* Keep the oldest-first default when local storage is unavailable. */ }
    let detailItemID = null;
    let selectedBookID = null;
    let bookPageReturnHash = "";
    // Curated-shelf candidate pools, keyed by sorted media kinds. Rebuilt when
    // the catalog or the copy grouping changes.
    const listCandidateState = new Map();
    let listIndexGeneration = 0;
    const progressByID = new Map();

    function sortBookmarkEntries(entries, mode) {
      const addedOrder = (a, b) => {
        const aTime = Date.parse(a.queuedAt || "");
        const bTime = Date.parse(b.queuedAt || "");
        if (Number.isFinite(aTime) && Number.isFinite(bTime) && aTime !== bTime) return aTime - bTime;
        return a.index - b.index;
      };
      return [...entries].sort((a, b) => {
        if (mode === "manual") return a.index - b.index;
        if (mode === "newest") return -addedOrder(a, b);
        if (mode === "title") {
          return String(a.item?.sortTitle || a.item?.title || "").localeCompare(String(b.item?.sortTitle || b.item?.title || "")) || a.index - b.index;
        }
        if (mode === "author") {
          return String(a.item?.author || "").localeCompare(String(b.item?.author || "")) ||
            String(a.item?.sortTitle || a.item?.title || "").localeCompare(String(b.item?.sortTitle || b.item?.title || "")) || a.index - b.index;
        }
        return addedOrder(a, b);
      });
    }

    const TOP_100_BOOKS = [
      "Don Quixote", "Middlemarch", "War and Peace", "The Great Gatsby", "Beloved", "Ulysses", "One Hundred Years of Solitude", "The Brothers Karamazov", "Anna Karenina", "Madame Bovary",
      "Pride and Prejudice", "Jane Eyre", "Moby-Dick", "The Odyssey", "The Iliad", "The Divine Comedy", "Crime and Punishment", "The Count of Monte Cristo", "The Lord of the Rings", "The Hobbit",
      "1984", "Brave New World", "The Catcher in the Rye", "To Kill a Mockingbird", "The Grapes of Wrath", "Invisible Man", "The Sound and the Fury", "The Sun Also Rises", "Their Eyes Were Watching God", "The Color Purple",
      "The Road", "The Handmaid's Tale", "One Flew Over the Cuckoo's Nest", "The Bell Jar", "The Stranger", "The Metamorphosis", "The Trial", "The Master and Margarita", "The Name of the Rose", "The Shadow of the Wind",
      "The Old Man and the Sea", "Of Mice and Men", "The Little Prince", "The Death of Ivan Ilyich", "The Alchemist", "The Book Thief", "The Kite Runner", "The Remains of the Day", "Atonement", "The Goldfinch",
      "The Secret History", "The God of Small Things", "The Brief Wondrous Life of Oscar Wao", "The Underground Railroad", "The Nickel Boys", "The Overstory", "Cloud Atlas", "The Amazing Adventures of Kavalier & Clay", "The Corrections", "2666",
      "Dune", "Foundation", "The Left Hand of Darkness", "Neuromancer", "The Dispossessed", "The War of the Worlds", "Fahrenheit 451", "Snow Crash", "The Three-Body Problem", "Project Hail Mary",
      "A Wizard of Earthsea", "A Game of Thrones", "The Name of the Wind", "The Fifth Season", "The Last Unicorn", "The Once and Future King", "The Chronicles of Narnia", "His Dark Materials", "The Wheel of Time", "The Way of Kings",
      "Dracula", "Frankenstein", "The Haunting of Hill House", "The Shining", "The Exorcist", "The Murder of Roger Ackroyd", "The Hound of the Baskervilles", "The Big Sleep", "Gone Girl", "The Silence of the Lambs",
      "The Republic", "Meditations", "Nicomachean Ethics", "The Prince", "The Art of War", "The Histories", "Sapiens", "A Brief History of Time", "Cosmos", "The Selfish Gene",
      "On the Origin of Species", "Silent Spring", "The Diary of a Young Girl", "Night", "The Autobiography of Malcolm X", "Long Walk to Freedom", "The Power Broker", "Steve Jobs", "Educated", "The Year of Magical Thinking"
    ].slice(0, 100);

    const RECOMMENDED_LISTS = [
      ["Sonder Top 100 Books to Read or Listen To", "A cross-genre 100-title queue. Follow it to keep the audiobooks you own in ranked order and see what is still missing.", TOP_100_BOOKS],
      ["Western Tradition: A Reading Path", "A selective path from Greek and Roman foundations through European literature and the global works that reshaped it—not a definitive canon.", [
        "The Iliad", "The Odyssey", "The Histories", "The Book of Job", "History of the Peloponnesian War", "Antigone", "The Republic", "Nicomachean Ethics", "The Aeneid", "Metamorphoses",
        "The Bible", "Meditations", "Confessions", "The Consolation of Philosophy", "The Divine Comedy", "The Canterbury Tales", "The Decameron", "The Book of the City of Ladies", "The Prince", "Don Quixote",
        "Essays", "Hamlet", "King Lear", "Utopia", "Paradise Lost", "Leviathan", "Second Treatise of Government", "Gulliver's Travels", "Candide", "The Social Contract",
        "A Vindication of the Rights of Woman", "Faust", "Pride and Prejudice", "Frankenstein", "Lyrical Ballads", "Jane Eyre", "Moby-Dick", "On the Origin of Species", "War and Peace", "Middlemarch",
        "Crime and Punishment", "The Brothers Karamazov", "The Communist Manifesto", "The Souls of Black Folk", "The Interpretation of Dreams", "The Great Gatsby", "Ulysses", "Mrs Dalloway", "The Trial", "1984",
        "Things Fall Apart", "One Hundred Years of Solitude", "The Fire Next Time", "Beloved", "Midnight's Children", "The Handmaid's Tale",
      ]],
      ["Greek & Roman Classics", "Epic, drama, history, philosophy, and poetry from ancient Greece and Rome, read in English translation.", [
        "The Iliad", "The Odyssey", "The Oresteia", "Antigone", "Oedipus Rex", "Medea", "Lysistrata", "The Histories", "History of the Peloponnesian War", "The Republic",
        "Symposium", "Apology", "Nicomachean Ethics", "Poetics", "The Aeneid", "The Georgics", "Metamorphoses", "On the Nature of Things", "On Duties", "Commentaries on the Gallic War",
        "History of Rome", "Parallel Lives", "Letters from a Stoic", "The Odes of Horace", "Satires of Horace", "The Golden Ass", "Satyricon", "The Annals", "The Twelve Caesars", "Meditations", "The Consolation of Philosophy",
      ]],
      ["Great English-Language Books", "Major works first written in English, from early literature to British, Irish, American, and global Anglophone voices.", [
        "Beowulf", "The Canterbury Tales", "Sir Gawain and the Green Knight", "Le Morte d'Arthur", "Hamlet", "King Lear", "Othello", "The Tempest", "Paradise Lost", "The Pilgrim's Progress",
        "Gulliver's Travels", "Robinson Crusoe", "A Vindication of the Rights of Woman", "Pride and Prejudice", "Emma", "Frankenstein", "Lyrical Ballads", "Jane Eyre", "Wuthering Heights", "Great Expectations",
        "Leaves of Grass", "Moby-Dick", "Narrative of the Life of Frederick Douglass", "Adventures of Huckleberry Finn", "Middlemarch", "The Picture of Dorian Gray", "The Importance of Being Earnest", "The Souls of Black Folk", "The Turn of the Screw", "Songs of Innocence and of Experience",
        "Ulysses", "The Great Gatsby", "The Waste Land", "Mrs Dalloway", "To the Lighthouse", "Their Eyes Were Watching God", "The Sound and the Fury", "The Grapes of Wrath", "A Room of One's Own", "Native Son",
        "Invisible Man", "Things Fall Apart", "A House for Mr Biswas", "Wide Sargasso Sea", "The Fire Next Time", "Beloved", "The Handmaid's Tale", "The Remains of the Day", "Midnight's Children", "The God of Small Things",
        "The Brief Wondrous Life of Oscar Wao", "The Underground Railroad", "The Overstory", "The Nickel Boys", "I Know Why the Caged Bird Sings", "Howl and Other Poems", "The Complete Poems of Emily Dickinson",
      ]],
      ["Best Books of All Time", "A cross-cultural shelf across fiction, drama, poetry, philosophy, and testimony—an invitation, not an objective ranking.", [
        "The Iliad", "The Odyssey", "The Analects", "The Bhagavad Gita", "The Qur'an", "The Republic", "The Aeneid", "Metamorphoses", "The Tale of Genji", "The Bible",
        "Confessions", "The Divine Comedy", "The Canterbury Tales", "The Decameron", "One Thousand and One Nights", "Don Quixote", "Essays", "Hamlet", "The Prince", "Paradise Lost",
        "Dream of the Red Chamber", "Leviathan", "Gulliver's Travels", "Candide", "The Social Contract", "Pride and Prejudice", "Frankenstein", "Jane Eyre", "Moby-Dick", "Leaves of Grass",
        "War and Peace", "Middlemarch", "Crime and Punishment", "Anna Karenina", "The Brothers Karamazov", "Adventures of Huckleberry Finn", "The Souls of Black Folk", "The Interpretation of Dreams", "The Great Gatsby", "Ulysses",
        "The Waste Land", "The Trial", "The Diary of a Young Girl", "Things Fall Apart", "One Hundred Years of Solitude", "The Fire Next Time", "Beloved", "Midnight's Children", "The Handmaid's Tale", "Persepolis",
        "The God of Small Things", "The Remains of the Day", "The Brief Wondrous Life of Oscar Wao", "The Underground Railroad", "The Overstory",
      ]],
      ["Best Novels of All Time", "A broad, cross-cultural reading path through landmark novels—not a ranked or complete canon.", [
        "The Tale of Genji", "Dream of the Red Chamber", "Don Quixote", "Robinson Crusoe", "Pride and Prejudice", "Emma", "Jane Eyre", "Wuthering Heights", "The Scarlet Letter", "Frankenstein",
        "Great Expectations", "Madame Bovary", "Les Misérables", "Moby-Dick", "War and Peace", "Anna Karenina", "Middlemarch", "Crime and Punishment", "The Brothers Karamazov", "Adventures of Huckleberry Finn",
        "The Portrait of a Lady", "The Picture of Dorian Gray", "In Search of Lost Time", "The Magic Mountain", "Ulysses", "The Great Gatsby", "Mrs Dalloway", "The Sound and the Fury", "Their Eyes Were Watching God", "The Grapes of Wrath",
        "The Trial", "Things Fall Apart", "The Master and Margarita", "One Hundred Years of Solitude", "The Name of the Rose", "Invisible Man", "The Handmaid's Tale", "Beloved", "The God of Small Things", "Midnight's Children",
        "The Remains of the Day", "The Brief Wondrous Life of Oscar Wao", "The Underground Railroad", "The Nickel Boys", "The Overstory",
      ]],
      ["Best Nonfiction of All Time", "A cross-era shelf of history, science, philosophy, memoir, and arguments that changed public life.", [
        "The Histories", "The Republic", "Confessions", "The Prince", "Essays", "The Art of War", "Leviathan", "Second Treatise of Government", "The Social Contract", "The Wealth of Nations",
        "A Vindication of the Rights of Woman", "The Communist Manifesto", "On the Origin of Species", "Narrative of the Life of Frederick Douglass", "The Souls of Black Folk", "The Diary of a Young Girl", "The Autobiography of Malcolm X", "The Fire Next Time", "The Feminine Mystique", "Silent Spring",
        "The Power Broker", "The Gulag Archipelago", "The Selfish Gene", "A Brief History of Time", "The Warmth of Other Suns", "The Year of Magical Thinking",
      ]],
      ["Best American Books", "A wide American shelf across fiction, poetry, memoir, and writing about the nation.", [
        "The Scarlet Letter", "Moby-Dick", "Leaves of Grass", "Adventures of Huckleberry Finn", "The Souls of Black Folk", "The Great Gatsby", "The Sound and the Fury", "The Grapes of Wrath", "Their Eyes Were Watching God", "Native Son",
        "The Fire Next Time", "Invisible Man", "To Kill a Mockingbird", "The Autobiography of Malcolm X", "Slaughterhouse-Five", "I Know Why the Caged Bird Sings", "The Color Purple", "Beloved", "The Things They Carried", "The Brief Wondrous Life of Oscar Wao",
        "The Underground Railroad", "The Nickel Boys", "The Overstory", "The Great Believers", "The Age of Innocence",
      ]],
      ["Best British Books", "A wide survey of literature from England, Scotland, and Wales across periods and forms.", [
        "Beowulf", "The Canterbury Tales", "Sir Gawain and the Green Knight", "Hamlet", "King Lear", "Macbeth", "Paradise Lost", "The Pilgrim's Progress", "Gulliver's Travels", "Robinson Crusoe",
        "Pride and Prejudice", "Emma", "Jane Eyre", "Wuthering Heights", "Great Expectations", "Middlemarch", "Tess of the d'Urbervilles", "Dracula", "The Picture of Dorian Gray", "The Importance of Being Earnest",
        "The Waste Land", "Mrs Dalloway", "To the Lighthouse", "The Lord of the Rings", "1984", "A Clockwork Orange", "The Remains of the Day", "Trainspotting", "Wolf Hall", "Harry Potter and the Philosopher's Stone",
      ]],
      ["Best World Literature", "Landmark stories and ideas from multiple literary traditions, in original works and translation.", [
        "The Epic of Gilgamesh", "The Iliad", "The Odyssey", "The Bhagavad Gita", "The Analects", "The Ramayana", "The Mahabharata", "The Tale of Genji", "The Qur'an", "One Thousand and One Nights",
        "The Divine Comedy", "The Decameron", "Don Quixote", "Journey to the West", "Dream of the Red Chamber", "The Count of Monte Cristo", "Les Misérables", "War and Peace", "Crime and Punishment", "The Brothers Karamazov",
        "The Stranger", "The Master and Margarita", "Things Fall Apart", "One Hundred Years of Solitude", "The Cairo Trilogy", "Snow Country", "Persepolis", "Midnight's Children", "The God of Small Things", "The Kite Runner",
      ]],
      ["Best Books of the 20th Century", "Modern classics across the novel, poetry, memoir, and political thought.", [
        "In Search of Lost Time", "Ulysses", "The Waste Land", "The Magic Mountain", "The Sound and the Fury", "The Great Gatsby", "Mrs Dalloway", "To the Lighthouse", "The Trial", "The Stranger",
        "The Grapes of Wrath", "Their Eyes Were Watching God", "1984", "Things Fall Apart", "One Hundred Years of Solitude", "The Master and Margarita", "The Lord of the Rings", "Beloved", "The Handmaid's Tale", "Midnight's Children",
        "The Name of the Rose", "The Remains of the Day", "The Diary of a Young Girl", "The Fire Next Time", "The God of Small Things",
      ]],
      ["Best Books of the 21st Century", "A living list of influential novels, memoirs, and nonfiction published since 2000.", [
        "The Road", "2666", "The Brief Wondrous Life of Oscar Wao", "The Overstory", "The Underground Railroad", "The Nickel Boys", "The Kite Runner", "The Book Thief", "Atonement", "The Corrections",
        "The Goldfinch", "The Amazing Adventures of Kavalier & Clay", "A Visit from the Goon Squad", "Wolf Hall", "Never Let Me Go", "Life of Pi", "Gilead", "The Sympathizer", "The Fifth Season", "My Brilliant Friend",
        "The Sellout", "Lincoln in the Bardo", "The Warmth of Other Suns", "Sapiens", "Educated", "The Year of Magical Thinking",
      ]],
      ["Best Short Books", "Canonical books you can finish in a weekend.", ["The Little Prince", "The Death of Ivan Ilyich", "The Stranger", "The Metamorphosis", "The Old Man and the Sea"]],
      ["Best Long Books", "Big, immersive novels worth the commitment.", ["The Count of Monte Cristo", "Les Misérables", "War and Peace", "The Lord of the Rings", "Infinite Jest"]],
      ["Best Debut Novels", "First novels that announced major voices.", ["Frankenstein", "The Bell Jar", "The God of Small Things", "The Secret History", "The Kite Runner"]],
      ["Best Science Fiction", "The essential science-fiction canon.", ["The War of the Worlds", "Brave New World", "Dune", "The Left Hand of Darkness", "Snow Crash"]],
      ["Best Fantasy", "The fantasy books that shaped the genre.", ["The Hobbit", "The Lord of the Rings", "A Wizard of Earthsea", "The Last Unicorn", "A Game of Thrones"]],
      ["Best Mystery Novels", "Unforgettable puzzles, detectives, and crimes.", ["The Murder of Roger Ackroyd", "The Hound of the Baskervilles", "The Big Sleep", "The Name of the Rose", "The Girl with the Dragon Tattoo"]],
      ["Best Horror Books", "The essential canon of literary horror.", ["Dracula", "Frankenstein", "The Haunting of Hill House", "The Exorcist", "The Shining"]],
      ["Best Romance Novels", "Enduring stories about love and longing.", ["Pride and Prejudice", "Jane Eyre", "Wuthering Heights", "Persuasion", "Love in the Time of Cholera"]],
      ["Best Biographies", "Lives that illuminate character, power, and history.", ["The Power Broker", "Long Walk to Freedom", "The Autobiography of Malcolm X", "Steve Jobs", "Alexander Hamilton"]],
      ["Best Memoirs", "Personal testimony with lasting literary power.", ["Night", "The Year of Magical Thinking", "Educated", "The Glass Castle", "When Breath Becomes Air"]],
      ["Best Philosophy Books", "Ancient and modern arguments about ethics, politics, knowledge, freedom, and how to live.", [
        "The Analects", "The Bhagavad Gita", "Tao Te Ching", "The Republic", "Symposium", "Nicomachean Ethics", "Meditations", "Letters from a Stoic", "The Enchiridion", "Confessions", "The Consolation of Philosophy", "Essays", "The Prince",
        "Leviathan", "Discourse on Method", "Meditations on First Philosophy", "A Treatise of Human Nature", "The Social Contract", "The Wealth of Nations", "A Vindication of the Rights of Woman", "On Liberty", "Beyond Good and Evil", "Thus Spoke Zarathustra",
        "The Second Sex", "The Myth of Sisyphus", "Being and Time", "The Wretched of the Earth", "The Human Condition", "A Theory of Justice",
      ]],
      ["Best Poetry Books", "A path through epic, lyric, and modern poetry across languages and centuries.", [
        "The Iliad", "The Odyssey", "Beowulf", "The Divine Comedy", "The Canterbury Tales", "The Faerie Queene", "Paradise Lost", "Songs of Innocence and of Experience", "Lyrical Ballads", "The Prelude",
        "Leaves of Grass", "The Complete Poems of Emily Dickinson", "The Waste Land", "Four Quartets", "The Collected Poems of W. B. Yeats", "The Collected Poems of Langston Hughes", "Howl and Other Poems", "The Essential Rumi", "Citizen: An American Lyric", "The Collected Poems of Seamus Heaney",
      ]]
    ].map(([name, description, titles], index) => ({ id: `recommended-${index}`, name, description, titles }));

    // ── Curated shelves for every catalog ──────────────────────────────────
    // Titles are compared the way the web UI always has: lowercase, alphanumerics
    // only, so "Sapiens: A Brief History" and "sapiens a brief history" agree.
    function listTitleKey(value) {
      return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
    }

    // The book shelves above were the only curated data in Sonder, and they
    // only ever matched ebooks and audiobooks. Nothing about a list is
    // book-specific, so the same engine now also drives movies, shows, and
    // documentaries: each list declares which media kinds it can match, and
    // each entry is either "Title" or "Title (Year)".
    //
    // The year is what makes a film list trustworthy. "The Thing" is both a
    // 1982 Carpenter film and a 2011 prequel, "Dune" spans 1984 and 2021, and
    // "It" spans every decade. An entry that names a year only matches a
    // catalog entry carrying the same year; an entry without one stays
    // title-only, which is all that genre shelves ever needed.
    //
    // These are selections, not complete canons, and each list says so. The
    // goal is a shelf that is mostly present in a real library: a list you
    // already half own is what makes the remaining half a queue.
    const CURATED_KINDS = {
      book: ["ebook", "audiobook"],
      movie: ["movie"],
      tv: ["tvShow"],
      doc: ["documentary"],
    };

    const CURATED_MOVIE_LISTS = [
      ["Greatest Movies of All Time", "A cross-decade selection from the major critics' polls — the films the canon cannot be argued without.", "movie", [
        "Metropolis (1927)", "M (1931)", "Bicycle Thieves (1948)", "Citizen Kane (1941)", "Rashomon (1950)",
        "Tokyo Story (1953)", "Seven Samurai (1954)", "The Searchers (1956)", "On the Waterfront (1954)", "Sunset Boulevard (1950)",
        "Vertigo (1958)", "Yojimbo (1961)", "Lawrence of Arabia (1962)", "8½ (1963)", "2001: A Space Odyssey (1968)",
        "Psycho (1960)", "The Godfather (1972)", "The Godfather Part II (1974)", "Jaws (1975)", "Taxi Driver (1976)",
        "Annie Hall (1977)", "Apocalypse Now (1979)", "Raging Bull (1980)", "Chinatown (1974)", "Blade Runner (1982)",
        "Rear Window (1954)", "Casablanca (1942)", "Modern Times (1936)", "Some Like It Hot (1959)", "Singin' in the Rain (1952)",
        "The Apartment (1960)", "Star Wars (1977)", "The Shining (1980)", "Das Boot (1981)", "Ran (1985)",
        "Cinema Paradiso (1988)", "Goodfellas (1990)", "Schindler's List (1993)", "Pulp Fiction (1994)", "Fight Club (1999)",
        "Good Will Hunting (1997)", "In the Mood for Love (2000)", "Mulholland Drive (2001)", "There Will Be Blood (2007)",
        "Get Out (2017)", "La Haine (1995)", "Oldboy (2003)", "Solaris (1972)", "Stalker (1979)",
        "Portrait of a Lady on Fire (2019)", "Parasite (2019)", "Platoon (1986)", "Amadeus (1984)", "The Untouchables (1987)",
        "Fargo (1996)", "Titanic (1997)", "No Country for Old Men (2007)", "Whiplash (2014)", "Moonlight (2016)"
      ]],
      ["American Cinema Essentials", "A selection from AFI's 100 American Classics and the wider canon of American film.", "movie", [
        "Citizen Kane (1941)", "The Grapes of Wrath (1940)", "Casablanca (1942)", "Gone with the Wind (1939)", "The Maltese Falcon (1941)",
        "The Bridge on the River Kwai (1957)", "Ben-Hur (1959)", "Singin' in the Rain (1952)", "On the Waterfront (1954)", "Some Like It Hot (1959)",
        "The Apartment (1960)", "West Side Story (1961)", "The Godfather (1972)", "The Godfather Part II (1974)", "Jaws (1975)",
        "Rocky (1976)", "Annie Hall (1977)", "Star Wars (1977)", "Apocalypse Now (1979)", "Raging Bull (1980)",
        "E.T. the Extra-Terrestrial (1982)", "Terms of Endearment (1983)", "Amadeus (1984)", "Platoon (1986)", "The Untouchables (1987)",
        "Rain Man (1988)", "Goodfellas (1990)", "The Silence of the Lambs (1991)", "Schindler's List (1993)", "Forrest Gump (1994)",
        "Braveheart (1995)", "Pulp Fiction (1994)", "Fargo (1996)", "Titanic (1997)", "Saving Private Ryan (1998)",
        "The Matrix (1999)", "Gladiator (2000)", "A Beautiful Mind (2001)", "Chicago (2002)", "Million Dollar Baby (2004)",
        "Crash (2005)", "The Departed (2006)", "No Country for Old Men (2007)", "Slumdog Millionaire (2008)", "The Hurt Locker (2008)",
        "The Social Network (2010)", "The Artist (2011)", "Argo (2012)", "12 Years a Slave (2013)", "Birdman (2014)",
        "The Revenant (2015)", "Moonlight (2016)", "La La Land (2016)", "Get Out (2017)", "Green Book (2018)",
        "Parasite (2019)", "Nomadland (2020)", "Everything Everywhere All at Once (2022)"
      ]],
      ["The Criterion Essentials", "Restorations and filmmaker spotlights that made the standard for serious home viewing.", "movie", [
        "Bicycle Thieves (1948)", "Pather Panchali (1955)", "Tokyo Story (1953)", "Rashomon (1950)", "Seven Samurai (1954)",
        "Yojimbo (1961)", "High and Low (1963)", "Persona (1966)", "Andrei Rublev (1966)", "Stalker (1979)",
        "Apocalypse Now (1979)", "The Godfather (1972)", "Vertigo (1958)", "Rear Window (1954)", "Sunset Boulevard (1950)",
        "Some Like It Hot (1959)", "The 400 Blows (1959)", "Breathless (1960)", "La Dolce Vita (1960)", "The Saragossa Manuscript (1965)",
        "The Battle of Algiers (1966)", "Black Girl (1966)", "In the Mood for Love (2000)", "Beau Travail (1999)", "Wanda (1970)",
        "The Last Emperor (1987)", "Fitzcarraldo (1982)", "Paris, Texas (1984)", "Wings of Desire (1987)", "Cleo from 5 to 7 (1962)",
        "Last Year at Marienbad (1971)", "The 39 Steps (1935)", "Kind Hearts and Coronets (1949)", "The Ascent (1977)", "Black Orpheus (1959)"
      ]],
      ["Science Fiction and Space", "The ideas, machines, and first contacts that keep the genre moving forward.", "movie", [
        "2001: A Space Odyssey (1968)", "Solaris (1972)", "Star Wars (1977)", "Close Encounters of the Third Kind (1977)", "Alien (1979)",
        "Blade Runner (1982)", "The Thing (1982)", "E.T. the Extra-Terrestrial (1982)", "Tron (1982)", "The Terminator (1984)",
        "Back to the Future (1985)", "Aliens (1986)", "Total Recall (1990)", "Terminator 2: Judgment Day (1991)", "12 Monkeys (1995)",
        "The Fifth Element (1997)", "Gattaca (1997)", "The Matrix (1999)", "Primer (2004)", "Serenity (2005)",
        "District 9 (2009)", "Moon (2009)", "Inception (2010)", "Source Code (2011)", "Looper (2012)",
        "Gravity (2013)", "Her (2013)", "Under the Skin (2013)", "Interstellar (2014)", "Ex Machina (2014)",
        "Arrival (2016)", "Passengers (2016)", "Annihilation (2018)", "Upgrade (2018)", "The Martian (2015)",
        "Blade Runner 2049 (2017)", "Dune (2021)", "Everything Everywhere All at Once (2022)", "Nope (2022)", "Poor Things (2023)",
        "The Substance (2024)", "Coherence (2013)", "Sunshine (2007)", "Stalker (1979)", "Minority Report (2002)"
      ]],
      ["Crime, Noir and Thrillers", "Traps, cons, and moral pressure — the sharpest plot-driven films in the library.", "movie", [
        "The Maltese Falcon (1941)", "Double Indemnity (1944)", "The Big Sleep (1946)", "Out of the Past (1947)", "Laura (1944)",
        "Touch of Evil (1958)", "Vertigo (1958)", "The Manchurian Candidate (1962)", "Rosemary's Baby (1968)", "The French Connection (1971)",
        "Chinatown (1974)", "Jaws (1975)", "The Deer Hunter (1978)", "The Shining (1980)", "Blade Runner (1982)",
        "Scarface (1983)", "Prizzi's Honor (1985)", "The Untouchables (1987)", "Die Hard (1988)", "Goodfellas (1990)",
        "The Silence of the Lambs (1991)", "Cape Fear (1991)", "Basic Instinct (1992)", "Reservoir Dogs (1992)", "True Romance (1993)",
        "Léon: The Professional (1994)", "Pulp Fiction (1994)", "Fargo (1996)", "L.A. Confidential (1997)", "Heat (1995)",
        "The Usual Suspects (1995)", "Se7en (1995)", "Good Will Hunting (1997)", "Memento (2000)", "Snatch (2001)",
        "The Prestige (2006)", "Zodiac (2007)", "No Country for Old Men (2007)", "The Departed (2006)", "Collateral (2004)",
        "Prisoners (2013)", "Gone Girl (2014)", "The Town (2010)", "Drive (2011)", "Nightcrawler (2014)", "Argo (2012)"
      ]],
      ["Horror and Dread", "The genre's essentials, from practical effects to the films that made being scared respectable.", "movie", [
        "Night of the Living Dead (1968)", "The Omen (1976)", "The Wicker Man (1973)", "The Texas Chain Saw Massacre (1974)", "Jaws (1975)",
        "Alien (1979)", "The Shining (1980)", "The Evil Dead (1981)", "The Thing (1982)", "Poltergeist (1982)",
        "A Nightmare on Elm Street (1984)", "The Fly (1986)", "The Exorcist (1973)", "The Silence of the Lambs (1991)", "Misery (1990)",
        "Halloween (1978)", "The Blair Witch Project (1999)", "The Sixth Sense (1999)", "Final Destination (2000)", "Scream (1996)",
        "The Ring (2002)", "28 Days Later (2002)", "The Descent (2005)", "Ginger Snaps (2006)", "REC (2007)",
        "Let the Right One In (2008)", "Sinister (2012)", "The Conjuring (2013)", "It (2017)", "Hereditary (2018)",
        "Us (2019)", "Midsommar (2019)", "Get Out (2017)", "A Quiet Place (2018)", "The Lighthouse (2019)", "The Babadook (2014)",
        "The Witch (2015)", "It Follows (2014)", "Suspiria (1977)", "Possession (1981)", "The Others (2001)", "Coraline (2009)"
      ]],
      ["Animation and Family Favourites", "Hand-drawn milestones and modern studio peaks for the whole household.", "movie", [
        "Akira (1988)", "My Neighbor Totoro (1988)", "Grave of the Fireflies (1988)", "The Nightmare Before Christmas (1993)", "Aladdin (1992)",
        "Beauty and the Beast (1991)", "The Lion King (1994)", "Toy Story (1995)", "Mulan (1998)", "Princess Mononoke (1997)",
        "The Iron Giant (1999)", "Spirited Away (2001)", "Shrek (2001)", "Finding Nemo (2003)", "The Triplets of Belleville (2003)",
        "The Incredibles (2004)", "Howl's Moving Castle (2004)", "Ratatouille (2007)", "Ponyo (2008)", "WALL-E (2008)",
        "Up (2009)", "Coraline (2009)", "The Secret of Kells (2009)", "Toy Story 3 (2010)", "Ernest & Celestine (2012)",
        "Frozen (2013)", "Song of the Sea (2014)", "Inside Out (2015)", "Moana (2016)", "Your Name (2016)",
        "Kubo and the Two Strings (2016)", "Coco (2017)", "The Boss Baby (2017)", "Wolfwalkers (2020)", "Turning Red (2022)",
        "Belle (2021)", "The Boy and the Heron (2023)", "Only Yesterday (1991)", "Whisper of the Heart (1995)", "Persepolis (2007)",
        "When Marnie Was There (2014)", "The Red Turtle (2016)", "The Willoughbys (2020)", "Poupelle of Chimney Town (2020)"
      ]],
      ["Recent Award Winners", "Best Picture and Best Director winners of the last fifteen years.", "movie", [
        "The Departed (2006)", "No Country for Old Men (2007)", "Slumdog Millionaire (2008)", "The Hurt Locker (2009)", "The King's Speech (2010)",
        "The Artist (2011)", "Argo (2012)", "12 Years a Slave (2013)", "Birdman (2014)", "The Revenant (2015)",
        "Spotlight (2015)", "Moonlight (2016)", "La La Land (2016)", "The Shape of Water (2017)", "Get Out (2017)",
        "Black Panther (2018)", "Green Book (2018)", "Parasite (2019)", "Nomadland (2020)", "CODA (2021)",
        "Everything Everywhere All at Once (2022)", "Oppenheimer (2023)", "Anora (2024)", "The Substance (2024)", "Sinners (2025)"
      ]]
    ];

    const CURATED_TV_LISTS = [
      ["Greatest Television of All Time", "The dramatic canon: the shows that made prestige television a form.", "tv", [
        "The Twilight Zone (1959)", "NYPD Blue (1993)", "The X-Files (1993)", "Oz (1997)", "The Sopranos (1999)",
        "The West Wing (1999)", "24 (2001)", "Band of Brothers (2001)", "Six Feet Under (2001)", "The Wire (2002)",
        "The Shield (2002)", "Arrested Development (2003)", "Deadwood (2004)", "Rome (2005)", "The Office (2005)",
        "Damages (2007)", "Breaking Bad (2008)", "Boston Legal (2004)", "Fargo (2014)", "Halt and Catch Fire (2014)",
        "Justified (2010)", "Mad Men (2007)", "Boardwalk Empire (2010)", "Downton Abbey (2010)", "The Leftovers (2014)",
        "Bates Motel (2013)", "The Americans (2013)", "Ozark (2017)", "Succession (2018)", "The Marvelous Mrs. Maisel (2018)",
        "Mr. Robot (2015)", "Better Call Saul (2015)", "The Expanse (2015)", "Twin Peaks (1990)", "The Simpsons (1989)",
        "Chernobyl (2019)", "Andor (2022)", "Severance (2022)", "Fleabag (2016)", "The Bear (2022)"
      ]],
      ["Prestige and Period Drama", "Corsets, empires, matriarchs, and the slow burn of a serious period production.", "tv", [
        "Downton Abbey (2010)", "Mad Men (2007)", "The Crown (2016)", "Boardwalk Empire (2010)", "The Tudors (2007)",
        "Wolf Hall (2015)", "The Knick (2015)", "The Gilded Age (2022)", "Victoria (2016)", "Poldark (2015)",
        "The White Princess (2017)", "Peaky Blinders (2013)", "Narcos (2015)", "The Man in the High Castle (2015)", "Brave New World (2020)",
        "Chernobyl (2019)", "The Terror (2018)", "The Last Kingdom (2015)", "Black Sails (2014)", "Versailles (2015)",
        "Outlander (2014)", "The Alienist (2018)", "Normal People (2020)", "Anne with an E (2017)"
      ]],
      ["Comedy Worth Rewatching", "Sitcoms and dramedies with a long shelf life and a quotable line per episode.", "tv", [
        "Seinfeld (1989)", "The Simpsons (1989)", "Friends (1994)", "That '70s Show (1998)", "Futurama (1999)",
        "Black Books (2000)", "Curb Your Enthusiasm (2000)", "Arrested Development (2003)", "Peep Show (2003)", "The Office (2005)",
        "It's Always Sunny in Philadelphia (2005)", "30 Rock (2006)", "Community (2009)", "Parks and Recreation (2009)", "Modern Family (2009)",
        "Sherlock (2010)", "Silicon Valley (2014)", "BoJack Horseman (2014)", "Brooklyn Nine-Nine (2013)", "Schitt's Creek (2015)",
        "The Good Place (2016)", "Insecure (2016)", "Derry Girls (2016)", "Detectorists (2014)", "Veep (2012)",
        "Ramy (2019)", "Abbott Elementary (2021)", "The Bear (2022)", "Atlanta (2018)", "Shrill (2019)",
        "Ted Lasso (2020)", "Mythic Quest (2019)", "Never Have I Ever (2020)", "Rick and Morty (2013)", "Beef (2023)",
        "Raising Dion (2019)", "Cobra Kai (2018)", "GLOW (2017)", "Baskets (2016)", "Nathan for You (2013)"
      ]],
      ["Speculative and Genre Series", "The shows that turned genre television into a delivery system for ideas.", "tv", [
        "The X-Files (1993)", "Buffy the Vampire Slayer (1997)", "Firefly (2002)", "Lost (2004)", "Battlestar Galactica (2004)",
        "Doctor Who (2005)", "Supernatural (2005)", "Fringe (2008)", "True Blood (2008)", "The Vampire Diaries (2009)",
        "Game of Thrones (2011)", "Person of Interest (2011)", "Black Mirror (2011)", "The Walking Dead (2010)", "Stranger Things (2016)",
        "Westworld (2016)", "The Handmaid's Tale (2017)", "Dark (2017)", "The Expanse (2015)", "The Orville (2017)",
        "Better Call Saul (2015)", "Mr. Robot (2015)", "Legion (2017)", "Maniac (2018)", "Devs (2020)",
        "Foundation (2021)", "The Wheel of Time (2021)", "Severance (2022)", "Silo (2022)", "The Last of Us (2023)",
        "Fallout (2024)", "3 Body Problem (2024)", "Shōgun (2024)", "The Sympathizer (2024)", "Ripley (2024)",
        "Scavengers Reign (2023)", "His Dark Materials (2019)", "Arcane (2021)", "Pantheon (2022)", "Blue Eye Samurai (2023)", "Andor (2022)"
      ]]
    ];

    const CURATED_DOC_LISTS = [
      ["Greatest Documentaries", "Non-fiction features that made the form feel like a category worth chasing.", "doc", [
        "Nanook of the North (1922)", "Häxan (1922)", "Man with a Movie Camera (1929)", "Let There Be Light (1946)", "Tokyo Olympiad (1961)",
        "Titicut Follies (1967)", "Salesman (1969)", "7 Up (1969)", "Grey Gardens (1975)", "Harlan County War (1976)",
        "The Last Waltz (1978)", "The Thin Blue Line (1988)", "Paris Is Burning (1990)", "Hoop Dreams (1994)", "Crumb (1994)",
        "When We Were Kings (1996)", "The Last Days (1998)", "One Day in September (1999)", "Spellbound (2002)", "Born into Brothels (2004)",
        "Grizzly Man (2005)", "March of the Penguins (2005)", "Man on Wire (2008)", "The Cove (2009)", "Winter on Fire (2012)",
        "Searching for Sugar Man (2012)", "The Act of Killing (2012)", "20 Feet from Stardom (2013)", "Citizenfour (2014)", "Amy (2015)",
        "13th (2016)", "I Am Not Your Negro (2016)", "American Factory (2019)", "The Cave (2019)", "Crip Camp (2019)",
        "Knife Skills (2019)", "The Social Dilemma (2020)", "Collective (2020)", "The Reason I Jump (2020)", "My Octopus Teacher (2020)",
        "The Dissident (2020)", "All That Breathes (2021)", "Fire of Love (2022)", "The Territory (2022)", "OJ: Made in America (2016)",
        "Summer of Soul (2021)", "The Greatest Night in Pop (2024)", "Get Back (2021)", "Super/Man (2022)"
      ]],
      ["Nature, Science and Space", "Oceans, planets, and animals — the nonfiction shelf that makes a living room feel bigger.", "doc", [
        "Nanook of the North (1922)", "Microcosmos (1996)", "Winged Migration (2001)", "The Blue Planet (2001)", "Volcanoes of the Deep Sea (2003)",
        "Deep Sea 3D (2006)", "Earth (2007)", "Oceans (2009)", "The Planets (2009)", "Island (2011)",
        "African Cats (2011)", "Chasing Ice (2012)", "Cave of Forgotten Dreams (2010)", "The Elephant Queen (2018)", "The Hunt (2015)",
        "Planet Earth II (2016)", "Deep Blue (2017)", "The Biggest Little Farm (2018)", "Honeyland (2019)", "Free Solo (2018)",
        "Night on Earth (2020)", "A Life on Our Planet (2020)", "My Octopus Teacher (2020)", "The Elephant Whisperers (2022)", "Sea Rex (2020)",
        "The Last Honey Hunter (2017)", "Antarctica (2015)", "The Hottest August (2019)", "Fire (2015)", "The Story of Plastic (2018)",
        "Wildcat (2022)", "Snow (2023)", "The Secret Life of Elephants (2018)", "Cosmos: A Spacetime Odyssey (2014)", "The Planets (2019)"
      ]],
      ["History, War and Power", "Archives, tribunals, and turning points told by people who were in the room.", "doc", [
        "Hearts and Minds (1974)", "Shoah (1985)", "The Thin Blue Line (1988)", "The War (1994)", "The War Rooms (1993)",
        "The Longest Day (1962)", "Sahara (1943)", "The Last Days (1998)", "The Fog of War (2003)", "The Lookout (2009)",
        "The Gatekeepers (2012)", "How to Survive a Plague (2012)", "Winter on Fire (2012)", "The Tillman Story (2010)", "The Queen of Versailles (2012)",
        "The 5th Estate (2013)", "Citizenfour (2014)", "The Program (2015)", "The Panama Papers (2016)", "Into the Whirlwind (2016)",
        "Icarus (2017)", "Last Men in Aleppo (2017)", "The Price of Everything (2018)", "American Factory (2019)", "The Reason I Jump (2020)",
        "Collective (2020)", "Navalny (2022)", "The 12th Victim (2020)", "Attica (2021)", "The Commandant's Shadow (2023)",
        "The Territory (2022)", "Fire of Love (2022)", "The Dissident (2020)", "Crip Camp (2019)", "OJ: Made in America (2016)"
      ]],
      ["Music, Art and Performance", "Concert films, studio documentaries, and the people behind the records.", "doc", [
        "Let There Be Light (1946)", "Gimme Shelter (1970)", "Wattstax (1973)", "The Last Waltz (1978)", "The Decline of Western Civilization (1978)",
        "Stop Making Sense (1983)", "Kurt & Courtney (1997)", "Buena Vista Social Club (1999)", "Standing in the Shadows of Motown (2002)", "Tin Drum (2008)",
        "The Yes Men (2003)", "Moonage Daydream (2012)", "Searching for Sugar Man (2012)", "20 Feet from Stardom (2013)", "Amy (2015)",
        "The Beatles: Eight Days a Week (2016)", "The Myth of Fingerprints (2018)", "The Last Movie Painter (2019)", "Be Water (2020)", "Stardust (2020)",
        "Summer of Soul (2021)", "The Lady and the Dale (2021)", "Catching Fire: The Story of Anita Pallenberg (2022)", "The Greatest Night in Pop (2024)", "Get Back (2021)",
        "Serge Gainsbourg: Gainsbourg et ses complices (2010)", "Jaco (2015)", "Listen to Me Marlon (2015)", "Chasing Great (2016)", "The Velvet Underground (2021)", "I Am Divine (2019)"
      ]]
    ];

    // Curated entries are "Title" or "Title (Year)". Parsing is memoized because
    // dozens of book shelves share one 100-title array.
    const CURATED_TITLE_YEAR = /^(.+?)\s*\((\d{4})\)\s*$/;
    const curatedEntryCache = new Map();
    function parseCuratedEntry(entry) {
      const value = String(entry || "");
      const hit = curatedEntryCache.get(value);
      if (hit) return hit;
      const match = CURATED_TITLE_YEAR.exec(value);
      const parsed = match
        ? { title: match[1].trim(), year: Number(match[2]) }
        : { title: value, year: 0 };
      curatedEntryCache.set(value, parsed);
      return parsed;
    }

    // One registry for every catalog. Books keep their historical `titles`
    // field so the existing shelf UI keeps working; every list also exposes
    // parsed `entries` and the `kinds` it can match against. `signature`
    // identifies shelves that hold identical titles, which is how the many
    // differently-named "top 100 books" lists are recognised as one shelf.
    const curatedSignature = entries => entries.map(entry => `${listTitleKey(entry.title)}|${entry.year || ""}`).join("");
    const CURATED_LISTS = [
      ...RECOMMENDED_LISTS.map(list => ({
        id: list.id, name: list.name, description: list.description,
        kinds: CURATED_KINDS.book, titles: list.titles,
        entries: list.titles.map(parseCuratedEntry),
      })),
      ...[...CURATED_MOVIE_LISTS, ...CURATED_TV_LISTS, ...CURATED_DOC_LISTS].map(
        ([name, description, kind, titles], index) => ({
          id: `curated-${index}`, name, description, kinds: CURATED_KINDS[kind],
          titles, entries: titles.map(parseCuratedEntry),
        })),
    ].map(list => ({ ...list, signature: curatedSignature(list.entries) }));

    // Which media kinds does this tab browse? Drives both the curated shelf
    // picker and the list add-row search so neither offers an item the user
    // cannot see.
    function tabCatalogKinds(tab = activeTab) {
      return (kindByTab[tab] ? [kindByTab[tab]] : null) ?? [];
    }

    function curatedListsForKinds(kinds) {
      if (!kinds || !kinds.length) return [];
      return CURATED_LISTS.filter(list => list.kinds.some(kind => kinds.includes(kind)));
    }

    function curatedKindsInPool(list, pool = listPoolKinds()) {
      const matching = (pool || []).filter(kind => list.kinds.includes(kind));
      return matching.length ? matching : list.kinds;
    }

    function isLegacyTop100List(list) {
      const tags = new Set(list?.tags || []);
      if (tags.has("sonder-top-100")) return true;
      const bookCount = (list?.items || []).filter(entry => ["audiobook", "ebook"].includes(entry.item?.kind)).length;
      return tags.has("recommended") && tags.has("curated") && bookCount >= 20;
    }

    function savedListForRecommendation(recommendation) {
      return lists.find(list => list.name === recommendation.name ||
        (recommendation.entries.length === 100 && isLegacyTop100List(list)));
    }

    function setListActionStatus(message) {
      const status = $("#listActionStatus");
      if (!status) return;
      status.textContent = message;
      status.hidden = !message;
    }

    function recommendationForSavedList(list) {
      return CURATED_LISTS.find(candidate => candidate.name === list?.name) ||
        (isLegacyTop100List(list) ? CURATED_LISTS.find(candidate => candidate.entries.length === 100 && candidate.kinds.includes("audiobook")) : null);
    }

    const { api, escapeHTML, formatTime } = window.Sonder;

    let libraryLayout = "rails";
    let hideEmptyLibraries = true;
    let showAllLibraryTab = false;
    function applyLibraryLayout(value) {
      libraryLayout = String(value || "rails").toLowerCase() === "classic" ? "classic" : "rails";
      if (typeof document === "undefined") return;
      if (document.documentElement) document.documentElement.dataset.libraryLayout = libraryLayout;
      if (document.body) document.body.dataset.libraryLayout = libraryLayout;
    }

    function applyTheme(preset) {
      const theme = preset || "earthy";
      document.documentElement.dataset.theme = theme;
      document.body.dataset.theme = theme;
    }

    // Query/element helpers tolerate a missing DOM so the pure logic in this
    // file can be evaluated in tests without a browser.
    const $ = sel => (typeof document === "undefined" ? null : document.querySelector(sel));
    function on(selector, event, handler) {
      const el = $(selector);
      if (el && typeof el.addEventListener === "function") el.addEventListener(event, handler);
    }

    // --- built-in player ---------------------------------------------------
    // One persistent media element, kept outside every re-rendered region, so
    // audio keeps playing while you browse. The controller docks to the bottom
    // and drives both audio and video; video can be collapsed to audio-only.
    const DIRECT_AUDIO = new Set(["mp3", "m4a", "m4b", "aac", "flac", "wav", "ogg"]);
    const DIRECT_VIDEO = new Set(["mp4", "m4v", "mov", "webm"]);
    const VIDEO_KINDS = new Set(["movie", "tvShow", "documentary"]);

    // playbackPlan decides how an item plays in the built-in player: a direct
    // byte-range stream when the browser can decode the container, otherwise
    // the server's on-the-fly fMP4 transcode (mkv, avi, ...). Audiobook
    // containers such as .m4b are MP4 audio and play directly when the browser
    // supports their probed codec (including Opus in MP4).
    const preparedVideos = new Map();

    function playbackPlan(item) {
      if (preparedVideos.has(item.id)) {
        const playlist = preparedVideos.get(item.id);
        return { mode: "video", url: nativeHLSAvailable() ? playlist : playlist.replace(/index\.m3u8$/, "download.mp4?inline=1") };
      }
      const format = String(item.format || "").toLowerCase();
      const kind = String(item.kind || "");
      if (DIRECT_AUDIO.has(format)) return { mode: "audio", url: "/stream/" + item.id };
      if (DIRECT_VIDEO.has(format)) return { mode: "video", url: "/stream/" + item.id };
      if (VIDEO_KINDS.has(kind)) return { mode: "video", url: "/stream/" + item.id + "?transcode=1" };
      return null;
    }

    function mediaLabel(mode) { return mode === "audio" ? "Audio" : "Video"; }

    let nowPlayingItem = null;
    let nowPlayingMode = "audio";
    let npVideoTranscoded = false;
    let npVideoOffset = 0;
    let npHLSGeneration = 0;
    const npHLSClientID = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    let npSeeking = false;
    let npLastSaved = 0;
    let npPlaybackAttempt = null;
    let npPlaybackRestore = null;
    let npResumeCheckpoint = null;
    // Multi-part book playback. nowPlayingParts is null for a single-file item,
    // so every existing behaviour is unchanged; when it is set, the player
    // advances through the parts on "ended" and saves progress per part, which
    // is the granularity the server stores it at.
    let nowPlayingParts = null;
    let nowPlayingPartIndex = 0;
    let npQueueOpen = false;
    let npSleepDeadline = 0;
    let npSleepAtPartEnd = false;
    // Book position (seconds) where "End of chapter" pauses, or null.
    let npSleepChapterEnd = null;
    let npSleepTimeout = null;
    let npAirPlayMedia = null;
    let npAirPlayAvailabilityHandler = null;
    let npAirPlayWirelessHandler = null;
    let nowPlayingChapters = null; // null while loading; [] when unavailable or absent.
    let nowPlayingChaptersAvailable = false;
    let npChapterRequest = 0;
    let npReadSession = null;
    const audiobookChapterCache = new Map();
    const audiobookChapterRequests = new Map();
    const bookChapterDetailRefreshes = new Set();

    const PENDING_PROGRESS_KEY = "tmSonderPendingProgress";
    const PENDING_READING_KEY = "tmSonderPendingReadingSessions";
    function localJSON(key, fallback) {
      try {
        const value = localStorage.getItem(key);
        return value ? JSON.parse(value) : fallback;
      } catch { return fallback; }
    }
    function writeLocalJSON(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private browsing/storage full */ }
    }
    function pendingProgress() {
      const value = localJSON(PENDING_PROGRESS_KEY, []);
      return Array.isArray(value) ? value : [];
    }
    const progressWritesByID = new Map();
    let lastProgressTimestampMS = 0;
    function progressTimestampIsAtLeast(left, right) {
      const leftMS = Date.parse(left || "");
      const rightMS = Date.parse(right || "");
      if (Number.isFinite(leftMS) && Number.isFinite(rightMS)) return leftMS >= rightMS;
      return String(left || "") >= String(right || "");
    }
    function nextProgressTimestamp(itemID) {
      const lastSavedMS = Date.parse(progressByID.get(itemID)?.updatedAt || "");
      lastProgressTimestampMS = Math.max(
        Date.now(),
        lastProgressTimestampMS + 1,
        Number.isFinite(lastSavedMS) ? lastSavedMS + 1 : 0,
      );
      return new Date(lastProgressTimestampMS).toISOString();
    }
    function writeProgressCheckpoint(record) {
      const previous = progressWritesByID.get(record.itemID) || Promise.resolve();
      const request = previous.catch(() => {}).then(() => fetch(api("/api/progress/" + record.itemID), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          seconds: record.seconds, duration: record.duration, updatedAt: record.updatedAt,
          baseUpdatedAt: record.baseUpdatedAt || undefined,
        }),
        keepalive: true,
      }));
      progressWritesByID.set(record.itemID, request);
      const cleanup = () => {
        if (progressWritesByID.get(record.itemID) === request) progressWritesByID.delete(record.itemID);
      };
      request.then(cleanup, cleanup);
      return request;
    }
    function refreshProgressUI(itemID) {
      if (selectedBookID !== itemID) return;
      const item = items.find(candidate => candidate.id === selectedBookID);
      if (!item) return;
      renderBookProgress(item);
      updateBookDetailPlaybackButton();
    }
    function settleProgressCheckpoint(checkpoint, session) {
      if (!session?.updatedAt) return false;
      const saved = {
        itemID: checkpoint.itemID,
        seconds: Number(session.seconds) || 0,
        duration: Number(session.duration) || checkpoint.duration,
        updatedAt: session.updatedAt,
      };
      const current = progressByID.get(checkpoint.itemID);
      // The server may restamp a checkpoint whose client clock is badly wrong,
      // so it is authoritative for its own stored record. A later local
      // checkpoint still wins until it has been saved too.
      if (!current || current.updatedAt === checkpoint.updatedAt ||
          progressTimestampIsAtLeast(saved.updatedAt, current.updatedAt)) {
        progressByID.set(checkpoint.itemID, saved);
      }
      clearPendingProgress(checkpoint.itemID, checkpoint.updatedAt);
      refreshProgressUI(checkpoint.itemID);
      return true;
    }
    // A rejected checkpoint means another device is ahead. If this tab is
    // still parked where it wrote that checkpoint, follow the newer position
    // now; otherwise its next checkpoint would honestly report the older spot
    // and supersede the newer one.
    function followAdoptedPosition(checkpoint, saved) {
      if (!nowPlayingItem || currentProgressTargetID() !== checkpoint.itemID) return;
      const media = npMedia();
      if (!media || media.ended) return;
      if (Math.abs(playbackPosition(media) - checkpoint.seconds) > 30) return;
      const duration = Number(media.duration) || 0;
      if (saved.seconds <= 5 || (duration > 0 && saved.seconds >= duration - 8)) return;
      if (saved.seconds <= playbackPosition(media) + 5) return;
      media.currentTime = saved.seconds;
      onTimeUpdate();
    }
    // The server refused this checkpoint because another device saved newer
    // progress. Its record is the truth even when this tab stamped a later
    // local time on an older position, so adopt it instead of retrying.
    function adoptServerProgress(checkpoint, session) {
      if (!checkpoint?.itemID || !session || !Number.isFinite(Number(session.seconds))) return false;
      const saved = {
        itemID: checkpoint.itemID,
        seconds: Number(session.seconds) || 0,
        duration: Number(session.duration) || checkpoint.duration,
        updatedAt: session.updatedAt || checkpoint.updatedAt,
      };
      progressByID.set(checkpoint.itemID, saved);
      clearPendingProgress(checkpoint.itemID, checkpoint.updatedAt);
      refreshProgressUI(checkpoint.itemID);
      followAdoptedPosition(checkpoint, saved);
      return true;
    }
    function savePendingProgress(record) {
      const pending = pendingProgress();
      const index = pending.findIndex(entry => entry.itemID === record.itemID);
      if (index < 0) pending.push(record);
      else if (progressTimestampIsAtLeast(record.updatedAt, pending[index].updatedAt)) pending[index] = record;
      writeLocalJSON(PENDING_PROGRESS_KEY, pending);
    }
    function clearPendingProgress(itemID, updatedAt) {
      const pending = pendingProgress().filter(entry => entry.itemID !== itemID || entry.updatedAt !== updatedAt);
      writeLocalJSON(PENDING_PROGRESS_KEY, pending);
    }
    function restorePendingProgress() {
      for (const record of pendingProgress()) {
        if (!record?.itemID || !Number.isFinite(Number(record.seconds))) continue;
        const current = progressByID.get(record.itemID);
        if (!current || !progressTimestampIsAtLeast(current.updatedAt, record.updatedAt)) {
          progressByID.set(record.itemID, record);
        }
      }
    }
    function serverCheckpointIsCurrent(serverRecord, localRecord) {
      return !!serverRecord && progressTimestampIsAtLeast(serverRecord.updatedAt, localRecord.updatedAt);
    }
    function replaceServerProgress(serverProgress = [], authoritative = false) {
      const previous = [...progressByID.entries()];
      const pending = new Set(pendingProgress().map(entry => entry.itemID));
      progressByID.clear();
      (serverProgress || []).forEach(record => {
        if (record?.itemID) progressByID.set(record.itemID, record);
      });
      if (authoritative) {
        // A deliberate refresh reports the newest writes that actually landed.
        // Only checkpoints that have not reached the server yet outrank it;
        // an old tab's in-memory copy may carry a later local timestamp on an
        // older position and must not be trusted here.
        for (const [itemID, record] of previous) {
          if (!pending.has(itemID)) continue;
          const serverRecord = progressByID.get(itemID);
          if (!serverRecord || progressTimestampIsAtLeast(record.updatedAt, serverRecord.updatedAt)) {
            progressByID.set(itemID, record);
          }
        }
      } else {
        // A library response can have started before a checkpoint finished
        // saving. Keep a newer in-memory checkpoint if that response is stale.
        for (const [itemID, record] of previous) {
          const serverRecord = progressByID.get(itemID);
          if (!serverRecord || !progressTimestampIsAtLeast(serverRecord.updatedAt, record.updatedAt)) {
            progressByID.set(itemID, record);
          }
        }
      }
      restorePendingProgress();
      replayPendingProgress(serverProgress).catch(() => {});
    }
    let progressRefreshRequest = null;
    let lastProgressRefreshMS = 0;
    // Re-read saved progress from the server. Used when a tab becomes visible
    // again so an open-for-days player cannot resume (or overwrite) a position
    // that another device has moved past.
    function refreshProgressFromServer(force = false) {
      if (typeof fetch !== "function") return Promise.resolve(false);
      if (progressRefreshRequest) return progressRefreshRequest;
      if (!force && lastProgressRefreshMS && Date.now() - lastProgressRefreshMS < 5000) {
        return Promise.resolve(true);
      }
      // Ask for saved positions only. Every playback checkpoint changes the
      // /api/library ETag, so refreshing from there downloaded the catalog.
      progressRefreshRequest = fetch(api("/api/progress"))
        .then(response => {
          if (!response.ok) throw new Error(`Progress refresh failed (${response.status})`);
          return response.json();
        })
        .then(data => {
          replaceServerProgress(data.progress ?? [], true);
          lastProgressRefreshMS = Date.now();
          const activeID = nowPlayingItem?.id || selectedBookID;
          if (activeID) {
            const item = items.find(candidate => candidate.id === activeID);
            if (item && item.kind === "audiobook") renderBookProgress(item);
          }
          if (selectedBookID) updateBookDetailPlaybackButton();
          return true;
        })
        .catch(() => false)
        .finally(() => { progressRefreshRequest = null; });
      return progressRefreshRequest;
    }
    async function replayPendingProgress(serverProgress = []) {
      const serverByID = new Map((serverProgress || []).map(record => [record.itemID, record]));
      for (const record of pendingProgress()) {
        if (!record?.itemID) continue;
        const current = serverByID.get(record.itemID);
        if (serverCheckpointIsCurrent(current, record)) {
          clearPendingProgress(record.itemID, record.updatedAt);
          continue;
        }
        try {
          const response = await writeProgressCheckpoint(record);
          const session = await response.json().catch(() => null);
          if (response.status === 409) {
            adoptServerProgress(record, session);
            continue;
          }
          if (!response.ok) continue;
          settleProgressCheckpoint(record, session);
        } catch { /* retry on the next page load or online event */ }
      }
    }
    function pendingReadingSessions() {
      const value = localJSON(PENDING_READING_KEY, []);
      return Array.isArray(value) ? value : [];
    }
    function savePendingReadingSession(payload) {
      const pending = pendingReadingSessions();
      const index = pending.findIndex(entry => entry.sessionID === payload.sessionID && entry.itemID === payload.itemID);
      if (index < 0) pending.push(payload);
      else if (payload.activeSeconds >= pending[index].activeSeconds) pending[index] = payload;
      writeLocalJSON(PENDING_READING_KEY, pending);
    }
    function clearPendingReadingSession(payload) {
      const pending = pendingReadingSessions().filter(entry =>
        entry.sessionID !== payload.sessionID || entry.itemID !== payload.itemID ||
        entry.activeSeconds > payload.activeSeconds || entry.mediaSeconds > payload.mediaSeconds);
      writeLocalJSON(PENDING_READING_KEY, pending);
    }
    async function postReadingSession(payload) {
      const response = await fetch(api("/api/reading/" + payload.itemID + "/sessions"), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload), keepalive: true,
      });
      if (!response.ok) throw new Error("Reading history could not be synced");
      const record = await response.json();
      readingByID.set(record.itemID, record);
      clearPendingReadingSession(payload);
      renderReadingLists();
      if (detailItemID === record.itemID && $("#detail")?.open) openDetail(detailItemID, true);
      if (selectedBookID) renderBookDetailByID(selectedBookID);
    }
    async function replayPendingReadingSessions() {
      for (const payload of pendingReadingSessions()) {
        if (!payload?.itemID || !payload?.sessionID) continue;
        try { await postReadingSession(payload); } catch { /* retry on the next visit */ }
      }
    }
    function makeSessionID() {
      try { if (window.crypto?.randomUUID) return window.crypto.randomUUID(); } catch { /* fallback below */ }
      return `read-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }
    function readingBookID(item) {
      if (!item || item.kind !== "audiobook") return "";
      const group = item.bookGroupID && bookGroupByID.get(item.bookGroupID);
      if (group?.length) return group[0].id;
      const parts = partsOf(item);
      return parts?.[0]?.id || item.id;
    }
    function sampleReadTime(finalSample = false) {
      const session = npReadSession;
      const media = npMedia();
      if (!session || !media || !Number.isFinite(media.currentTime)) return;
      const now = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
      const playing = !media.paused || finalSample;
      if (session.lastWall != null && playing) {
        const elapsed = (now - session.lastWall) / 1000;
        if (elapsed > 0 && elapsed <= 5) {
          session.activeSeconds += elapsed;
          const mediaDelta = media.currentTime - session.lastPosition;
          const expectedMax = Math.max(4, elapsed * Math.max(0.25, Number(media.playbackRate) || 1) * 2.5);
          if (mediaDelta > 0 && mediaDelta <= expectedMax) session.mediaSeconds += mediaDelta;
        }
      }
      session.lastWall = now;
      session.lastPosition = media.currentTime;
    }
    function persistReadSession(completed = false, close = false) {
      const session = npReadSession;
      if (!session) return;
      const payload = {
        itemID: session.itemID, sessionID: session.sessionID,
        activeSeconds: Math.round(session.activeSeconds * 10) / 10,
        mediaSeconds: Math.round(session.mediaSeconds * 10) / 10,
        ...(completed ? { completed: true } : {}),
      };
      if (completed || close) {
        session.closed = true;
        if (npReadSession === session) npReadSession = null;
      }
      if (!completed && payload.activeSeconds === session.lastSentActive && payload.mediaSeconds === session.lastSentMedia) return;
      session.lastSentActive = payload.activeSeconds;
      session.lastSentMedia = payload.mediaSeconds;
      savePendingReadingSession(payload);
      postReadingSession(payload).catch(() => {});
    }
    function startReadSession() {
      const itemID = readingBookID(nowPlayingItem);
      if (!itemID) return;
      if (npReadSession?.itemID === itemID && !npReadSession.closed) {
        npReadSession.lastWall = null;
        npReadSession.lastPosition = null;
        persistReadSession(false);
        return;
      }
      if (npReadSession) persistReadSession(false, true);
      npReadSession = {
        itemID, sessionID: makeSessionID(), activeSeconds: 0, mediaSeconds: 0,
        lastWall: null, lastPosition: null, lastSentActive: -1, lastSentMedia: -1, closed: false,
      };
      persistReadSession(false);
    }

    function readPlayerPreference(key, fallback, values) {
      try {
        const value = localStorage.getItem(key);
        return values.includes(value) ? value : fallback;
      } catch { return fallback; }
    }

    let npProgressScope = readPlayerPreference("sonder.player.progressScope", "book", ["book", "section"]);
    let npTimeDisplay = readPlayerPreference("sonder.player.timeDisplayMode", "total", ["total", "remaining", "eta"]);
    let npTimeReadoutStyle = readPlayerPreference("sonder.player.timeReadoutStyle", "plain", ["plain", "pill"]);
    let npChapterNumerals = readPlayerPreference("sonder.player.chapterNumerals", "arabic", ["arabic", "roman"]);
    // Shared with the rails page, so a speed chosen on either player sticks.
    const NP_RATES = ["0.75", "1", "1.25", "1.5", "1.75", "2"];
    const npSavedRate = readPlayerPreference("sonder.player.rate", "1", NP_RATES);

    function savePlayerPreference(key, value) {
      try { localStorage.setItem(key, value); } catch { /* storage may be disabled */ }
    }

    function setPlayerTimeReadoutStyle(style) {
      npTimeReadoutStyle = style === "pill" ? "pill" : "plain";
      savePlayerPreference("sonder.player.timeReadoutStyle", npTimeReadoutStyle);
      renderPlaybackProgress(bookTimeline());
    }

    function setPlayerChapterNumerals(style) {
      npChapterNumerals = style === "roman" ? "roman" : "arabic";
      savePlayerPreference("sonder.player.chapterNumerals", npChapterNumerals);
      renderPlaybackProgress(bookTimeline());
    }

    function formatChapterNumber(value) {
      const number = Math.trunc(Number(value));
      if (!Number.isSafeInteger(number) || number < 1) return String(value);
      if (npChapterNumerals !== "roman" || number > 3999) return String(number);
      const digits = [[1000,"M"],[900,"CM"],[500,"D"],[400,"CD"],[100,"C"],[90,"XC"],[50,"L"],[40,"XL"],[10,"X"],[9,"IX"],[5,"V"],[4,"IV"],[1,"I"]];
      let remaining = number, numeral = "";
      for (const [value, symbol] of digits) {
        while (remaining >= value) { numeral += symbol; remaining -= value; }
      }
      return numeral;
    }

    // The scope button's visible text says what it measures. It used to read
    // a bare count ("5") between the elapsed and total times, which named
    // nothing on screen and did not match the button's spoken label.
    function playbackScopeValue(section) {
      if (section?.kind === "chapter") {
        return `Chapter ${formatChapterNumber(section.chapter.index)} of ${formatChapterNumber(nowPlayingChapters.length)}`;
      }
      if (section?.kind === "part") return `Part ${nowPlayingPartIndex + 1} of ${nowPlayingParts.length}`;
      if (nowPlayingChaptersAvailable && nowPlayingChapters.length > 1) return `Book · ${formatChapterNumber(nowPlayingChapters.length)} chapters`;
      if (nowPlayingParts?.length > 1) return `Book · ${nowPlayingParts.length} parts`;
      return "Book";
    }

    function npMedia() { return $("#npMedia"); }

    function nativeHLSAvailable(media = npMedia()) {
      if (media?.canPlayType?.("application/vnd.apple.mpegurl") || media?.canPlayType?.("application/x-mpegURL")) return true;
      // iOS supports native HLS even when its MIME capability probe is empty.
      return typeof navigator !== "undefined" && /iPhone|iPad|iPod/.test(navigator.userAgent || "");
    }

    function playbackPosition(media = npMedia()) {
      return (npVideoTranscoded ? npVideoOffset : 0) + ((media && media.currentTime) || 0);
    }

    function transcodedVideoURL(item, offset) {
      const nativeHLS = nativeHLSAvailable();
      return api("/stream/" + item.id + "?transcode=1" + (nativeHLS ? "&delivery=hls&playback=" + encodeURIComponent(npHLSClientID) + "&generation=" + (++npHLSGeneration) : "") + "&ss=" + Math.max(0, offset).toFixed(3));
    }

    function renderAirPlayWirelessState() {
      const media = npMedia();
      const button = $("#npAirPlay");
      if (!button) return;
      const wireless = !!(media && media.webkitCurrentPlaybackTargetIsWireless);
      // Keep the video output shortcut discoverable before receiver discovery
      // completes. The native picker owns discovery and the current route.
      if (nowPlayingMode === "video" && typeof media?.webkitShowPlaybackTargetPicker === "function") {
        button.hidden = false;
        button.disabled = false;
      }
      setClassEnabled(button, "np-wireless-output", wireless);
      button.setAttribute("aria-pressed", wireless ? "true" : "false");
      button.setAttribute("aria-label", wireless ? "AirPlay output connected" : "Choose AirPlay output");
      button.title = wireless ? "AirPlay output connected" : "Choose AirPlay output";
    }

    function stopAirPlayAvailabilityListener() {
      if (npAirPlayMedia) {
        if (npAirPlayAvailabilityHandler) {
          npAirPlayMedia.removeEventListener("webkitplaybacktargetavailabilitychanged", npAirPlayAvailabilityHandler);
        }
        if (npAirPlayWirelessHandler) {
          npAirPlayMedia.removeEventListener("webkitcurrentplaybacktargetiswirelesschanged", npAirPlayWirelessHandler);
        }
      }
      npAirPlayMedia = null;
      npAirPlayAvailabilityHandler = null;
      npAirPlayWirelessHandler = null;
      const button = $("#npAirPlay");
      if (button) {
        button.hidden = true;
        button.disabled = true;
        setClassEnabled(button, "np-wireless-output", false);
        button.setAttribute("aria-pressed", "false");
        button.setAttribute("aria-label", "Choose AirPlay output");
        button.title = "Choose AirPlay output";
      }
    }

    function syncAirPlayAvailabilityListener() {
      const media = npMedia();
      const button = $("#npAirPlay");
      if (!media || !button || typeof media.webkitShowPlaybackTargetPicker !== "function") {
        stopAirPlayAvailabilityListener();
        return;
      }
      if (npAirPlayMedia === media) {
        renderAirPlayWirelessState();
        return;
      }
      stopAirPlayAvailabilityListener();
      npAirPlayAvailabilityHandler = event => {
        const available = event && event.availability === "available";
        const visible = available || nowPlayingMode === "video";
        button.hidden = !visible;
        button.disabled = !visible;
        if (visible) renderAirPlayWirelessState();
        else {
          setClassEnabled(button, "np-wireless-output", false);
          button.setAttribute("aria-pressed", "false");
          button.setAttribute("aria-label", "Choose AirPlay output");
        }
      };
      npAirPlayWirelessHandler = () => renderAirPlayWirelessState();
      media.addEventListener("webkitplaybacktargetavailabilitychanged", npAirPlayAvailabilityHandler);
      media.addEventListener("webkitcurrentplaybacktargetiswirelesschanged", npAirPlayWirelessHandler);
      npAirPlayMedia = media;
      renderAirPlayWirelessState();
    }

    function restoreSavedPlaybackRate() {
      const select = $("#npRate");
      if (select && NP_RATES.includes(npSavedRate)) select.value = npSavedRate;
    }

    function syncPlaybackRate(media) {
      if (!media) return;
      const rate = Number($("#npRate")?.value) || 1;
      media.defaultPlaybackRate = rate;
      media.playbackRate = rate;
    }

    // Put a paused element back at the saved position when a restored
    // background tab left it at 0 without the listener rewinding.
    function restorePausedMediaPosition() {
      const item = nowPlayingItem;
      const media = npMedia();
      if (!item || !media || !media.paused || media.ended) return;
      const targetID = currentProgressTargetID();
      if (!targetID) return;
      const seconds = Number(progressByID.get(targetID)?.seconds) || 0;
      if (seconds <= 5) return;
      const duration = Number(media.duration) || 0;
      if (duration > 0 && seconds >= duration - 8) return;
      if (Number(media.currentTime) >= 1) return;
      const apply = () => {
        if (nowPlayingItem?.id !== item.id || Number(media.currentTime) >= 1) return;
        media.currentTime = seconds;
        onTimeUpdate();
      };
      if (media.readyState >= 1) apply();
      else media.addEventListener("loadedmetadata", apply, { once: true });
    }

    function seekToSavedPosition(media, record) {
      const seconds = Number(record?.seconds) || 0;
      if (seconds <= 5) return;
      const duration = Number(media.duration) || 0;
      if (duration > 0 && seconds >= duration - 8) return;
      if (playbackPosition(media) >= seconds - 5) return;
      media.currentTime = seconds;
      onTimeUpdate();
    }

    // Starting playback stays synchronous so Safari keeps the tap's user
    // activation. Once the fresh position arrives, correct a tab that had been
    // left open while another device moved the book forward. expectedStart is
    // where this tab resumed; if the listener has already moved well past it,
    // leave them alone.
    async function reconcileResumeWithServer(item, expectedStart = 0) {
      if (!item) return;
      await refreshProgressFromServer();
      if (!nowPlayingItem || nowPlayingItem.id !== item.id) return;
      const media = npMedia();
      if (!media || media.ended) return;
      if (!media.paused && Math.abs(playbackPosition(media) - expectedStart) > 20) return;
      const parts = partsOf(item);
      if (!parts) {
        seekToSavedPosition(media, progressByID.get(item.id));
        return;
      }
      const target = resumePartIndex(parts);
      if (target === nowPlayingPartIndex) {
        seekToSavedPosition(media, progressByID.get(parts[target].id));
        return;
      }
      const shouldPlay = !media.paused;
      startBookPlayback(item, parts, target);
      if (!shouldPlay) pausePlayback();
    }

    function startPlaybackById(id) {
      const item = items.find(candidate => candidate.id === id);
      if (!item) return;
      if (nowPlayingItem && nowPlayingItem.id === id) {
        const media = npMedia();
        const startedAt = media ? playbackPosition(media) : 0;
        togglePlay();
        if (nowPlayingMode === "video") window.SonderVideoPresentation?.start("video");
        else if (isMobileViewport()) setPlayerExpanded(true);
        closeDetailOnMobile();
        refreshProgressFromServer().then(() => {
          if (!nowPlayingItem || nowPlayingItem.id !== id) return;
          const active = npMedia();
          if (!active || active.ended) return;
          // Only correct while the listener is still where playback began;
          // once they have moved on, their own position is the real one.
          if (Math.abs(playbackPosition(active) - startedAt) <= 20) {
            seekToSavedPosition(active, progressByID.get(currentProgressTargetID()));
          }
          restorePausedMediaPosition();
        }).catch(() => {});
        return;
      }
      const parts = partsOf(item);
      if (parts) {
        // Resume where the listener actually stopped, which is rarely part 1 of
        // a long book.
        const index = resumePartIndex(parts);
        const expectedStart = Number(progressByID.get(parts[index]?.id)?.seconds) || 0;
        startBookPlayback(item, parts, index);
        reconcileResumeWithServer(item, expectedStart).catch(() => {});
        return;
      }
      const record = progressFor(id);
      const resumeAt = record && record.seconds > 5 ? record.seconds : 0;
      startPlayback(item, resumeAt);
      reconcileResumeWithServer(item, resumeAt).catch(() => {});
    }

    function startBookPlayback(item, parts, index, seekTo = null) {
      const media = npMedia();
      if (!media) return;
      saveProgress(true);
      sampleReadTime(true);
      persistReadSession(false, true);
      nowPlayingItem = item;
      nowPlayingParts = parts;
      nowPlayingPartIndex = Math.min(Math.max(index | 0, 0), parts.length - 1);
      nowPlayingMode = "audio";
      npVideoTranscoded = false;
      npVideoOffset = 0;
      npLastSaved = 0;
      npSeeking = false;
      prepareNowPlayingShell(item, "audio");
      loadBookChapters(item);
      loadBookPart(true, seekTo);
      closeDetailOnMobile();
    }

    // Move to a part of the current book. A deliberate part jump preserves the
    // current play/pause state; automatic advancement always resumes playback.
    function loadBookPart(autoplay, seekTo = null) {
      const media = npMedia();
      const part = nowPlayingParts && nowPlayingParts[nowPlayingPartIndex];
      if (!media || !part) return;
      cancelPlaybackAttempt();
      npResumeCheckpoint = null;
      media.src = api("/stream/" + part.id);
      const expectedSrc = media.src;
      media.load();
      syncPlaybackRate(media);
      npLastSaved = 0;
      npSeeking = false;
      renderNowPlaying();
      const initial = bookTimeline();
      const rec = progressByID.get(part.id);
      const explicitSeek = seekTo !== null && Number.isFinite(seekTo);
      const resume = explicitSeek ? Math.max(0, seekTo) : (rec && rec.seconds) || 0;
      const start = explicitSeek ? resume : resume > 5 && resume < Math.max((part.durationSeconds || 0) - 8, 0) ? resume : 0;
      renderPlaybackProgress({ ...initial, position: initial.offset + start });
      updateMediaSession(nowPlayingItem);
      media.addEventListener("loadedmetadata", () => {
        if (media.src !== expectedSrc) return;
        syncPlaybackRate(media);
        if (explicitSeek ? resume < (media.duration || 0) : resume > 5 && resume < Math.max((media.duration || 0) - 8, 0)) {
          media.currentTime = resume;
        }
        onTimeUpdate();
      }, { once: true });
      if (autoplay) requestPlayback(media);
    }

    function advanceBookPart() {
      if (!nowPlayingParts) return false;
      if (nowPlayingPartIndex + 1 >= nowPlayingParts.length) return false;
      saveProgress(true);
      nowPlayingPartIndex += 1;
      loadBookPart(true);
      return true;
    }

    // The item progress must be written to: the part being played for a book,
    // the item itself otherwise. null when nothing is loaded.
    function currentProgressTargetID() {
      const part = nowPlayingParts && nowPlayingParts[nowPlayingPartIndex];
      if (part) return part.id;
      return nowPlayingItem ? nowPlayingItem.id : null;
    }

    function bookPartLabel() {
      if (!nowPlayingParts) return "";
      return `Part ${nowPlayingPartIndex + 1} of ${nowPlayingParts.length}`;
    }

    function fetchAudiobookChapterInfo(item) {
      if (!item || item.kind !== "audiobook" || typeof fetch !== "function") {
        return Promise.resolve({ available:false, chapters:[], error:true });
      }
      const cached = audiobookChapterCache.get(item.id);
      if (cached) return Promise.resolve(cached);
      const pending = audiobookChapterRequests.get(item.id);
      if (pending) return pending;

      const request = fetch(api(`/api/audiobooks/${encodeURIComponent(item.id)}/chapters`))
        .then(response => {
          if (!response.ok) throw new Error("Chapter information unavailable");
          return response.json();
        })
        .then(result => {
          const available = result?.available === true && Array.isArray(result.chapters);
          const chapters = available ? result.chapters.filter(chapter =>
            Number.isFinite(Number(chapter.startSeconds)) &&
            Number.isFinite(Number(chapter.endSeconds)) &&
            Number(chapter.endSeconds) > Number(chapter.startSeconds)
          ) : [];
          const info = { ...result, available, chapters, error:false };
          audiobookChapterCache.set(item.id, info);
          return info;
        })
        .catch(() => {
          const info = { available:false, chapters:[], error:true };
          audiobookChapterCache.set(item.id, info);
          return info;
        })
        .finally(() => audiobookChapterRequests.delete(item.id));
      audiobookChapterRequests.set(item.id, request);
      return request;
    }

    function requestBookDetailChapterInfo(item) {
      if (audiobookChapterCache.has(item.id) || bookChapterDetailRefreshes.has(item.id)) return;
      bookChapterDetailRefreshes.add(item.id);
      fetchAudiobookChapterInfo(item).then(() => {
        bookChapterDetailRefreshes.delete(item.id);
        if (nowPlayingItem?.id === item.id) {
          const info = audiobookChapterCache.get(item.id);
          nowPlayingChapters = info?.chapters || [];
          nowPlayingChaptersAvailable = info?.available === true;
          renderNowPlaying();
          renderPlaybackProgress(bookTimeline());
        }
        if (selectedBookID === item.id) refreshBookChapterPanels(item);
      });
    }

    function bookChapterSupportMarkup(item) {
      const info = audiobookChapterCache.get(item.id);
      if (!info) {
        requestBookDetailChapterInfo(item);
        return `<section class="book-chapter-support" data-state="checking" aria-live="polite">
          <div><strong>Checking for chapter breaks…</strong><p>Reading the audiobook’s chapter markers.</p></div>
        </section>`;
      }
      if (info.error) {
        return `<section class="book-chapter-support" data-state="unavailable" role="status">
          <div><strong>Could not check chapter markers</strong><p>Chapter information could not be read right now.</p>
          <button type="button" data-action="retry-book-chapters" data-id="${escapeHTML(item.id)}">Retry check</button></div>
        </section>`;
      }
      if (!info.available) {
        return `<section class="book-chapter-support" data-state="unavailable" role="status">
          <div><strong>Chapter information unavailable</strong><p>This audio file could not be checked for embedded chapter markers.</p></div>
        </section>`;
      }
      if (info.chapters.length > 1) {
        return `<section class="book-chapter-support" data-state="chaptered" role="status">
          <div><strong>${formatChapterNumber(info.chapters.length)} chapters detected</strong><p>You can jump between chapter breaks in the player.</p></div>
        </section>`;
      }
      const parts = partsOf(item);
      const note = parts?.length > 1
        ? `No chapter breaks are embedded. You can still move between the book’s ${parts.length} audio parts in the player.`
        : "This audiobook plays as one continuous track.";
      return `<section class="book-chapter-support" data-state="single" role="status">
        <div><strong>No chapter breaks embedded</strong><p>${escapeHTML(note)}</p></div>
      </section>`;
    }

    function retryBookChapterCheck(id) {
      const item = items.find(candidate => candidate.id === id && candidate.kind === "audiobook");
      if (!item) return;
      audiobookChapterCache.delete(item.id);
      requestBookDetailChapterInfo(item);
      refreshBookChapterPanels(item);
    }

    function loadBookChapters(item) {
      const request = ++npChapterRequest;
      nowPlayingChapters = null;
      nowPlayingChaptersAvailable = false;
      // A chapter end belongs to the book it was set on.
      npSleepChapterEnd = null;
      if (!item || item.kind !== "audiobook") {
        nowPlayingChapters = [];
        return;
      }
      fetchAudiobookChapterInfo(item).then(info => {
        if (request !== npChapterRequest || nowPlayingItem?.id !== item.id) return;
        nowPlayingChapters = info.chapters;
        nowPlayingChaptersAvailable = info.available;
        renderNowPlaying();
        renderPlaybackProgress(bookTimeline());
      });
    }

    function currentBookChapter(tl = bookTimeline()) {
      if (!nowPlayingChaptersAvailable || !nowPlayingChapters || nowPlayingChapters.length < 2) return null;
      const position = Math.max(0, tl.position || 0);
      for (let i = 0; i < nowPlayingChapters.length; i++) {
        const chapter = nowPlayingChapters[i];
        if (position >= chapter.startSeconds &&
            (position < chapter.endSeconds || (i === nowPlayingChapters.length - 1 && position <= chapter.endSeconds))) {
          return chapter;
        }
      }
      return null;
    }

    function currentBookSection(tl = bookTimeline()) {
      const chapter = currentBookChapter(tl);
      if (chapter) {
        return {
          kind: "chapter", label: `Chapter ${formatChapterNumber(chapter.index)} of ${formatChapterNumber(nowPlayingChapters.length)}`,
          start: chapter.startSeconds, end: chapter.endSeconds, chapter,
        };
      }
      if (!nowPlayingParts || nowPlayingParts.length < 2) return null;
      const media = npMedia();
      let start = 0;
      for (let i = 0; i < nowPlayingPartIndex; i++) start += nowPlayingParts[i].durationSeconds || 0;
      const part = nowPlayingParts[nowPlayingPartIndex];
      const duration = part?.durationSeconds || (media && media.duration) || 0;
      if (!(duration > 0)) return null;
      return {
        kind: "part", label: `Part ${nowPlayingPartIndex + 1} of ${nowPlayingParts.length}`,
        start, end: start + duration, part,
      };
    }

    function playbackProgressTimeline(book = bookTimeline()) {
      const section = npProgressScope === "section" ? currentBookSection(book) : null;
      if (!section) return { scope: "book", start: 0, position: book.position, total: book.total, section: null };
      const total = Math.max(0, section.end - section.start);
      return {
        scope: section.kind, start: section.start,
        position: Math.min(Math.max(book.position - section.start, 0), total),
        total, section,
      };
    }

    function playbackContextLabel(tl = bookTimeline()) {
      if (!nowPlayingItem || nowPlayingItem.kind !== "audiobook") return bookPartLabel() || kindLabel(nowPlayingItem?.kind);
      const chapter = currentBookChapter(tl);
      if (chapter) {
        const part = nowPlayingParts?.length > 1 ? ` · Part ${chapter.partIndex} of ${nowPlayingParts.length}` : "";
        return `Chapter ${formatChapterNumber(chapter.index)} of ${formatChapterNumber(nowPlayingChapters.length)}${part}`;
      }
      const part = bookPartLabel();
      if (nowPlayingChapters === null) return [part, "Checking chapter breaks…"].filter(Boolean).join(" · ");
      if (!nowPlayingChaptersAvailable) {
        const status = audiobookChapterCache.get(nowPlayingItem.id)?.error
          ? "Could not check chapter markers" : "Chapter information unavailable";
        return [part, status].filter(Boolean).join(" · ");
      }
      if (nowPlayingChapters.length > 1) return [part, "Finding current chapter…"].filter(Boolean).join(" · ");
      return [part, nowPlayingParts?.length > 1 ? "No chapter breaks" : "Single track · no chapter breaks"]
        .filter(Boolean).join(" · ");
    }

    function playbackFinishAt(view, now = Date.now()) {
      if (!(view.total > 0)) return null;
      const remaining = Math.max(0, view.total - view.position);
      const rate = Math.max(0.1, Number(npMedia()?.playbackRate) || 1);
      return now + remaining / rate * 1000;
    }

    function formatPlaybackFinish(view, now = Date.now()) {
      const finishAt = playbackFinishAt(view, now);
      if (finishAt === null) return "—";
      if (finishAt <= now) return "Finished";
      const startDate = new Date(now);
      const finishDate = new Date(finishAt);
      const options = { hour: "numeric", minute: "2-digit" };
      if (startDate.toDateString() !== finishDate.toDateString()) {
        options.weekday = "short";
        options.month = "short";
        options.day = "numeric";
      }
      return new Intl.DateTimeFormat(undefined, options).format(finishDate);
    }

    function playbackTimeModeLabel() {
      return ({ total: "Total", remaining: "Left", eta: "ETA" })[npTimeDisplay] || "Total";
    }

    function playbackTimeValue(view) {
      if (!(view.total > 0)) return "—";
      const remaining = Math.max(0, view.total - view.position);
      if (npTimeDisplay === "remaining") return formatTime(remaining);
      if (npTimeDisplay === "eta") return formatPlaybackFinish(view);
      return formatTime(view.total);
    }

    function playbackTimeModeName() {
      return ({ total: "Total time", remaining: "Time remaining", eta: "ETA finish" })[npTimeDisplay] || "Total time";
    }

    function togglePlaybackScope() {
      if (!currentBookSection()) return;
      npProgressScope = npProgressScope === "section" ? "book" : "section";
      savePlayerPreference("sonder.player.progressScope", npProgressScope);
      renderPlaybackProgress(bookTimeline());
    }

    function togglePlaybackTimeDisplay() {
      const modes = ["total", "remaining", "eta"];
      npTimeDisplay = modes[(modes.indexOf(npTimeDisplay) + 1) % modes.length];
      savePlayerPreference("sonder.player.timeDisplayMode", npTimeDisplay);
      renderPlaybackProgress(bookTimeline());
    }

    function renderAudiobookProgressControls(book, view) {
      const item = nowPlayingItem;
      const controls = $("#npBookProgressControls");
      const legacy = $("#npLegacySeekReadouts");
      const scopeButton = $("#npScopeToggle");
      const scopeLabel = $("#npScopeLabel");
      const timeButton = $("#npTimeToggle");
      const timeModeLabel = $("#npTimeModeLabel");
      const timeValue = $("#npTimeValue");
      const seek = $("#npSeek");
      const isAudiobook = !!item && item.kind === "audiobook" && nowPlayingMode === "audio";
      if (controls) controls.hidden = !isAudiobook;
      if (legacy) legacy.hidden = isAudiobook;
      if (!isAudiobook) return;

      const section = currentBookSection(book);
      const selectedSection = npProgressScope === "section" && section;
      if (scopeButton && scopeLabel) {
        scopeButton.disabled = !section;
        scopeLabel.textContent = selectedSection
          ? playbackScopeValue(section)
          : playbackScopeValue(null);
        scopeButton.setAttribute("aria-pressed", selectedSection ? "true" : "false");
        // The spoken name starts with the visible text (WCAG 2.5.3).
        scopeButton.setAttribute("aria-label", `${scopeLabel.textContent}. ` + (selectedSection
          ? "Switch to whole-book progress."
          : section
            ? `Switch to ${section.label.toLowerCase()} progress.`
            : nowPlayingChapters === null
              ? "Chapter markers are loading."
              : "No chapter or part section is available."));
        if (seek) {
          seek.setAttribute("aria-label", selectedSection
            ? `Seek within ${section.label.toLowerCase()}`
            : "Seek through the whole book");
        }
      }
      if (timeButton && timeModeLabel && timeValue) {
        timeButton.dataset.displayStyle = npTimeReadoutStyle;
        timeButton.classList.toggle("np-time-plain", npTimeReadoutStyle === "plain");
        timeButton.classList.toggle("np-time-pill", npTimeReadoutStyle === "pill");
        timeModeLabel.textContent = playbackTimeModeLabel();
        timeValue.textContent = playbackTimeValue(view);
        const scopeName = selectedSection ? section.label.toLowerCase() : "whole book";
        const modes = ["total", "remaining", "eta"];
        const nextMode = modes[(modes.indexOf(npTimeDisplay) + 1) % modes.length];
        const nextName = ({ total: "Total time", remaining: "Time remaining", eta: "ETA finish" })[nextMode];
        const currentName = playbackTimeModeName();
        const currentValue = playbackTimeValue(view);
        timeButton.setAttribute("aria-label", `${currentName}: ${currentValue} for the ${scopeName}. Tap to show ${nextName}.`);
        timeButton.title = `${currentName} · tap to show ${nextName}`;
      }
    }

    function setClassEnabled(node, className, enabled) {
      if (!node || !node.classList) return;
      if (typeof node.classList.toggle === "function") node.classList.toggle(className, !!enabled);
      else if (enabled && typeof node.classList.add === "function") node.classList.add(className);
      else if (!enabled && typeof node.classList.remove === "function") node.classList.remove(className);
    }

    // Mobile gets a real listening surface instead of asking the compact
    // desktop dock to carry every control. The same media element remains in
    // place, so expanding or minimizing never interrupts playback.
    function setPlayerExpanded(expanded) {
      const host = $("#nowPlaying");
      const body = typeof document !== "undefined" ? document.body : null;
      setClassEnabled(host, "np-mobile-expanded", expanded);
      setClassEnabled(body, "np-expanded", expanded);
      const button = $("#npMobileToggle");
      const label = $("#npMobileToggleText");
      if (button) {
        button.setAttribute("aria-expanded", expanded ? "true" : "false");
        button.setAttribute("aria-label", expanded ? "Minimize player" : "Open full player");
      }
      if (label) label.textContent = expanded ? "Minimize" : "Open player";
      const list = $("#npQueueList");
      if (list) list.hidden = !(expanded && npQueueOpen);
      if (!expanded) closeSleepMenu();
    }

    function isMobileViewport() {
      return typeof window !== "undefined" && typeof window.matchMedia === "function" &&
        window.matchMedia("(max-width: 700px)").matches;
    }
    window.SonderPlayerExpanded = setPlayerExpanded;

    // On a phone the detail dialog is an entry point into the player, not a
    // second surface that should remain stacked above it. Desktop keeps the
    // dialog open so the existing browse-and-play flow is unchanged.
    function closeDetailOnMobile() {
      if (!isMobileViewport()) return;
      const detail = $("#detail");
      if (detail?.open && typeof detail.close === "function") detail.close();
    }

    function closeSleepMenu(restoreFocus = false) {
      const overlay = $("#npSleepOverlay");
      const button = $("#npSleep");
      if (overlay) overlay.hidden = true;
      if (button) button.setAttribute("aria-expanded", "false");
      if (restoreFocus && button?.focus) button.focus({ preventScroll: true });
    }

    function renderSleepTimer() {
      const label = $("#npSleepLabel");
      if (!label) return;
      if (npSleepChapterEnd !== null) label.textContent = "End of chapter";
      else if (npSleepAtPartEnd) label.textContent = nowPlayingParts ? "End of part" : "End of book";
      else if (npSleepDeadline) label.textContent = `${Math.max(1, Math.ceil((npSleepDeadline - Date.now()) / 60000))}m left`;
      else label.textContent = "Off";
      const part = $("#npSleepPart");
      if (part) part.textContent = nowPlayingParts ? "End of part" : "End of book";
      // Offered only while a chapter is playing; books without chapter
      // markers keep "End of part/book".
      const chapterOption = $("#npSleepChapter");
      if (chapterOption) chapterOption.hidden = !currentBookChapter();
    }

    function clearSleepClock() {
      if (npSleepTimeout !== null) clearTimeout(npSleepTimeout);
      npSleepTimeout = null;
    }

    function finishSleepTimer() {
      clearSleepClock();
      npSleepDeadline = 0;
      npSleepAtPartEnd = false;
      npSleepChapterEnd = null;
      pausePlayback();
      saveProgress(true);
      const status = $("#npStatus");
      if (status) status.textContent = "Sleep timer ended. Playback paused.";
      renderSleepTimer();
      closeSleepMenu();
    }

    function checkSleepTimer() {
      if (npSleepDeadline && Date.now() >= npSleepDeadline) {
        finishSleepTimer();
        return;
      }
      if (npSleepChapterEnd !== null) {
        const position = bookTimeline().position || 0;
        if (position >= npSleepChapterEnd - 0.25) {
          // Playing across the chapter end stops here. A seek far past it
          // follows the chapter now playing instead of stopping at once.
          if (position - npSleepChapterEnd < 3) { finishSleepTimer(); return; }
          npSleepChapterEnd = currentBookChapter()?.endSeconds ?? null;
        }
      }
      renderSleepTimer();
    }

    function scheduleSleepClock() {
      clearSleepClock();
      if (!npSleepDeadline) return;
      npSleepTimeout = setTimeout(() => {
        checkSleepTimer();
        if (npSleepDeadline) scheduleSleepClock();
      }, Math.min(30000, Math.max(1000, npSleepDeadline - Date.now())));
    }

    function setSleepTimer(option, restoreFocus = true) {
      clearSleepClock();
      npSleepDeadline = 0;
      npSleepAtPartEnd = option === "part";
      npSleepChapterEnd = option === "chapter" ? currentBookChapter()?.endSeconds ?? null : null;
      const minutes = Number(option);
      if (Number.isFinite(minutes) && minutes > 0) npSleepDeadline = Date.now() + minutes * 60000;
      const status = $("#npStatus");
      if (status) status.textContent = "";
      renderSleepTimer();
      closeSleepMenu(restoreFocus);
      scheduleSleepClock();
    }

    function playbackPrompt() {
      return nowPlayingMode === "audio" ? "Tap Play to start this audiobook." : "Tap Play to start this video.";
    }

    function cancelPlaybackAttempt() {
      if (npPlaybackAttempt) clearTimeout(npPlaybackAttempt.timer);
      if (npPlaybackRestore) {
        npPlaybackRestore.media.removeEventListener("loadedmetadata", npPlaybackRestore.restore);
      }
      npPlaybackAttempt = null;
      npPlaybackRestore = null;
    }

    function pausePlayback() {
      cancelPlaybackAttempt();
      const media = npMedia();
      if (media) media.pause();
    }

    function requestPlayback(media) {
      if (!nowPlayingItem || !media) return;
      // Both a page tap and a lock-screen action must call play synchronously:
      // waiting for a fetch first can lose Safari's user activation.
      const saved = progressByID.get(currentProgressTargetID());
      const savedPosition = saved?.seconds > 0 && (!saved.duration || saved.seconds < saved.duration - 8) ? saved.seconds : 0;
      const currentPosition = Number.isFinite(media.currentTime) ? media.currentTime : 0;
      const position = npResumeCheckpoint?.position ??
        (npVideoTranscoded ? currentPosition :
        (currentPosition > 0 || (media.readyState >= 1 && !media.error) ? currentPosition : savedPosition));
      const rate = npResumeCheckpoint?.rate ?? (media.playbackRate || 1);
      cancelPlaybackAttempt();
      const attempt = { media, source: media.src, target: currentProgressTargetID(),
        position, rate, retried: false, loading: false, timer: null, generation: 0 };
      npPlaybackAttempt = attempt;
      const active = () => npPlaybackAttempt === attempt && nowPlayingItem &&
        media.src === attempt.source && currentProgressTargetID() === attempt.target;
      const status = message => { const el = $("#npStatus"); if (el) el.textContent = message; };
      const failed = error => {
        if (!active()) return;
        if (!attempt.retried && error?.name !== "NotAllowedError") { recover(); return; }
        cancelPlaybackAttempt();
        onPlayStateChange();
        status(error?.name === "NotAllowedError" ? playbackPrompt() :
          "Playback could not resume. Return to Sonder and tap Play to retry; your position is saved.");
      };
      const play = () => {
        if (!active()) return;
        const generation = ++attempt.generation;
        try {
          // Supported by newer Safari; leave unsupported browsers alone.
          if (typeof navigator !== "undefined" && navigator.audioSession) navigator.audioSession.type = "playback";
        } catch { /* optional audio-session API */ }
        try {
          const result = media.play();
          if (result && typeof result.catch === "function") result.catch(error => {
            if (active() && generation === attempt.generation) failed(error);
          });
        } catch (error) { failed(error); }
        if (!active() || generation !== attempt.generation) return;
        clearTimeout(attempt.timer);
        attempt.timer = setTimeout(() => {
          if (!active()) return;
          // A resolved play promise alone does not prove that iOS resumed audio.
          if (!media.paused && !attempt.loading && (media.currentTime > attempt.position + 0.05 || media.ended)) {
            cancelPlaybackAttempt();
          } else if (!attempt.retried) recover();
          else failed();
        }, media.src.includes("delivery=hls") || /\.m3u8(?:[?#]|$)/.test(media.src) ? 25000 : 8000);
      };
      const recover = () => {
        if (!active() || attempt.retried) return;
        if (npVideoTranscoded) {
          // Live fragmented MP4 cannot seek into bytes that have not arrived.
          // Ask ffmpeg to start a new stream at the absolute movie position.
          npVideoOffset += Math.max(0, attempt.position);
          attempt.position = 0;
          media.src = transcodedVideoURL(nowPlayingItem, npVideoOffset);
          attempt.source = media.src;
        }
        attempt.retried = true;
        attempt.loading = true;
        // A reload can emit pause/timeupdate at zero. Keep that transient state
        // out of checkpoints and restore this file's exact offset, not the head.
        npResumeCheckpoint = { position: attempt.position, rate: attempt.rate };
        const restore = () => {
          if (!active()) return;
          try {
            const duration = media.duration;
            if (!npVideoTranscoded) media.currentTime = Number.isFinite(duration) && duration > 0
              ? Math.min(attempt.position, Math.max(0, duration - 0.01)) : attempt.position;
            media.defaultPlaybackRate = attempt.rate;
            media.playbackRate = attempt.rate;
          } catch (error) { failed(error); return; }
          attempt.loading = false;
          npPlaybackRestore = null;
          npResumeCheckpoint = null;
          if (!media.paused) startReadSession();
          onTimeUpdate();
          updatePositionState();
        };
        npPlaybackRestore = { media, position: attempt.position, restore };
        media.addEventListener("loadedmetadata", restore, { once: true });
        status("Reconnecting at your saved position…");
        try { media.load(); } catch (error) { failed(error); return; }
        play();
      };
      status(nowPlayingMode === "video" ? "Starting video…" : "");
      if (npResumeCheckpoint || media.error || media.networkState === 3 || (npVideoTranscoded && media.ended)) recover();
      else play();
    }

    function renderPartQueue() {
      const queue = $("#npQueue");
      const list = $("#npQueueList");
      const title = $("#npQueueTitle");
      const toggle = $("#npQueueToggle");
      if (!queue || !list) return;
      if (!nowPlayingParts || nowPlayingParts.length < 2 || !nowPlayingItem || nowPlayingItem.kind !== "audiobook") {
        queue.hidden = true;
        list.innerHTML = "";
        return;
      }
      queue.hidden = false;
      if (title) {
        const chapterStatus = nowPlayingChapters === null ? "checking chapter breaks…"
          : !nowPlayingChaptersAvailable ? "chapter information unavailable"
          : nowPlayingChapters.length > 1 ? `${formatChapterNumber(nowPlayingChapters.length)} chapters`
          : "no chapter breaks";
        title.textContent = `${nowPlayingParts.length} parts · ${chapterStatus}`;
      }
      if (toggle) {
        toggle.textContent = npQueueOpen ? "Hide list" : "Show list";
        toggle.setAttribute("aria-expanded", npQueueOpen ? "true" : "false");
      }
      const wasVisible = !list.hidden;
      const previousScroll = list.scrollTop || 0;
      list.innerHTML = nowPlayingParts.map((part, index) => {
        const rec = progressByID.get(part.id);
        const duration = part.durationSeconds || rec?.duration || 0;
        const seconds = Math.max(0, rec?.seconds || 0);
        const ratio = duration > 0 ? Math.min(seconds / duration, 1) : 0;
        const state = index === nowPlayingPartIndex ? "Playing"
          : ratio >= 0.96 ? "Finished"
          : seconds > 5 ? `${formatProgressPercent(ratio * 100)}%` : "";
        const partTitle = part.title && part.title !== nowPlayingItem.title
          ? part.title : `Part ${index + 1}`;
        return `<li class="${index === nowPlayingPartIndex ? "current" : ""}">
          <button type="button" data-np-part-index="${index}" aria-current="${index === nowPlayingPartIndex ? "true" : "false"}">
            <span class="np-part-index">${String(index + 1).padStart(2, "0")}</span>
            <span class="np-part-name">${escapeHTML(partTitle)}</span>
            <span class="np-part-time">${formatTime(duration)}${state ? ` · ${state}` : ""}</span>
          </button>
        </li>`;
      }).join("");
      const expanded = typeof document !== "undefined" && document.body?.classList?.contains?.("np-expanded");
      list.hidden = !(npQueueOpen && expanded);
      if (!list.hidden) {
        if (wasVisible) list.scrollTop = previousScroll;
        else {
          const current = list.querySelector?.("li.current");
          if (current) list.scrollTop = Math.max(0, current.offsetTop - list.offsetTop - list.clientHeight / 2);
        }
      }
    }

    function selectBookPart(index) {
      if (!nowPlayingParts || !nowPlayingParts[index] || !nowPlayingItem) return;
      const media = npMedia();
      const shouldPlay = !!(media && !media.paused && !media.ended);
      saveProgress(true);
      nowPlayingPartIndex = index;
      loadBookPart(shouldPlay);
    }

    // Shared one-time setup for the player panel: visibility, the expand
    // control, the status line, and the media-session metadata.
    function prepareNowPlayingShell(item, mode, preservePresentation = false) {
      const host = $("#nowPlaying");
      if (host) {
        host.hidden = false;
        // Video starts visible; audio never shows a video surface.
        host.classList.toggle("np-audio-mode", mode === "audio");
      }
      if (typeof document !== "undefined") document.body.classList.add("np-visible");
      const expand = $("#npExpand");
      if (expand) {
        expand.hidden = mode === "audio" || Boolean(window.SonderVideoPresentation);
        expand.textContent = "⤡";
        expand.setAttribute("aria-label", "Hide video and keep playing");
        expand.setAttribute("aria-pressed", "true");
      }
      const status = $("#npStatus");
      if (status) status.textContent = "";
      // Audiobooks should feel like a listening app on a phone. Open the
      // dedicated surface immediately; the compact dock remains available
      // after the listener taps Minimize.
      if (mode === "video") {
        setPlayerExpanded(false);
        if (!preservePresentation) window.SonderVideoPresentation?.start(mode);
      } else {
        window.SonderVideoPresentation?.stop();
        setPlayerExpanded(mode === "audio" && isMobileViewport());
      }
      syncAirPlayAvailabilityListener();
      updateMediaSession(item);
    }

    function startPlayback(item, resumeAt = 0, explicitSeek = false) {
      if (item.kind === "movie") rememberMovieStart(item);
      const plan = playbackPlan(item);
      const media = npMedia();
      if (!plan || !media) return;
      saveProgress(true);
      sampleReadTime(true);
      persistReadSession(false, true);

      const preservePresentation = nowPlayingItem?.id === item.id && nowPlayingMode === "video" && plan.mode === "video";
      nowPlayingItem = item;
      // A single-file item clears any book queue, or the "ended" handler would
      // try to walk the previous book's parts.
      nowPlayingParts = null;
      nowPlayingPartIndex = 0;
      nowPlayingMode = plan.mode;
      npVideoTranscoded = plan.mode === "video" && plan.url.includes("transcode=1");
      npVideoOffset = npVideoTranscoded ? Math.max(0, Number(resumeAt) || 0) : 0;
      if (npVideoTranscoded && item.durationSeconds > 0 && npVideoOffset >= item.durationSeconds - 1) npVideoOffset = 0;
      npLastSaved = 0;
      npSeeking = false;
      loadBookChapters(item);

      cancelPlaybackAttempt();
      npResumeCheckpoint = null;
      media.src = npVideoTranscoded ? transcodedVideoURL(item, npVideoOffset) : api(plan.url);
      syncPlaybackRate(media);
      media.onerror = () => {
        const codecs = Array.isArray(item.probedAudioCodecs) ? item.probedAudioCodecs : [];
        const hasOpus = codecs.some(codec => String(codec).toLowerCase() === "opus");
        const opusSupport = typeof document !== "undefined"
          ? document.createElement("audio").canPlayType('audio/mp4; codecs="opus"') : "";
        if (hasOpus && !opusSupport) {
          const status = $("#npStatus");
          if (status) status.textContent = "This browser cannot decode Opus in MP4. Try the iOS app or a browser with Opus-in-MP4 support.";
        }
      };

      prepareNowPlayingShell(item, plan.mode, preservePresentation);
      renderNowPlaying();
      renderPlaybackProgress({ position: Math.max(0, resumeAt), total: item.durationSeconds || 0, multi: false });
      closeDetailOnMobile();

      const expectedSrc = media.src;
      media.addEventListener("loadedmetadata", () => {
        if (media.src !== expectedSrc) return;
        syncPlaybackRate(media);
        const duration = media.duration || 0;
        if (!npVideoTranscoded && (explicitSeek ? resumeAt >= 0 && resumeAt < duration : resumeAt > 5 && resumeAt < Math.max(duration - 8, 0))) media.currentTime = resumeAt;
        onTimeUpdate();
      }, { once: true });
      requestPlayback(media);
    }

    function togglePlay() {
      const media = npMedia();
      if (!nowPlayingItem || !media) return;
      if (media.paused) {
        const status = $("#npStatus");
        if (status) status.textContent = "";
        requestPlayback(media);
      } else pausePlayback();
    }

    function skipBy(delta) {
      const media = npMedia();
      if (!nowPlayingItem || !media) return;
      if (npVideoTranscoded) { seekBookTo(playbackPosition(media) + delta); return; }
      if (!Number.isFinite(media.duration)) return;
      cancelPlaybackAttempt();
      npResumeCheckpoint = null;
      media.currentTime = Math.min(Math.max(media.currentTime + delta, 0), media.duration || 0);
      onTimeUpdate();
    }

    function stopPlayback() {
      window.SonderVideoPresentation?.stop();
      const media = npMedia();
      cancelPlaybackAttempt();
      saveProgress(true);
      sampleReadTime(true);
      persistReadSession(false, true);
      stopAirPlayAvailabilityListener();
      npChapterRequest++;
      if (media) {
        media.pause();
        media.removeAttribute("src");
        media.load();
      }
      nowPlayingItem = null;
      npResumeCheckpoint = null;
      try { if (navigator.audioSession) navigator.audioSession.type = "auto"; } catch { /* optional API */ }
      nowPlayingParts = null;
      nowPlayingPartIndex = 0;
      nowPlayingChapters = null;
      nowPlayingChaptersAvailable = false;
      npQueueOpen = false;
      setSleepTimer("off", false);
      setPlayerExpanded(false);
      const host = $("#nowPlaying");
      if (host) host.hidden = true;
      if (typeof document !== "undefined") document.body.classList.remove("np-visible");
      if (typeof navigator !== "undefined" && "mediaSession" in navigator) {
        navigator.mediaSession.metadata = null;
        navigator.mediaSession.playbackState = "none";
      }
      const status = $("#npStatus");
      if (status) status.textContent = "";
      render();
    }

    // Progress is written on a 15s cadence, on pause/ended, and when the page
    // is hidden or unloaded, so background listening still records position.
    //
    // For a multi-part book the record belongs to the part being played, not to
    // the book's head row: the server keys progress by item id, and the head
    // row's own id is a real file that the listener is not currently hearing.
    // Writing the head's id would resume the book at the wrong file.
    function saveProgress(force = false) {
      const media = npMedia();
      const item = nowPlayingItem;
      if (npResumeCheckpoint) return;
      sampleReadTime();
      if (!item || !media || !media.duration || !Number.isFinite(media.currentTime)) return;
      const part = nowPlayingParts && nowPlayingParts[nowPlayingPartIndex];
      const targetID = currentProgressTargetID();
      if (!targetID) return;
      const position = playbackPosition(media);
      const previous = progressByID.get(targetID);
      // Restoring a backgrounded page can reset a paused media element to 0
      // without the listener rewinding, and a title with no local record may
      // already have progress on another device. Never let either transient
      // state erase a real listening position.
      if (position < 1 && !media.ended && (!previous || Number(previous.seconds) > 30)) return;
      if (!force && Math.abs(position - npLastSaved) < 15) return;
      npLastSaved = position;
      const payload = { seconds: position, duration: nowPlayingMode === "video" && item.durationSeconds > 0 ? item.durationSeconds : media.duration };
      const checkpoint = {
        itemID: targetID, seconds: payload.seconds, duration: payload.duration,
        updatedAt: nextProgressTimestamp(targetID),
        baseUpdatedAt: previous?.updatedAt || null,
      };
      progressByID.set(targetID, checkpoint);
      if (selectedBookID === item.id) renderBookProgress(item);
      savePendingProgress(checkpoint);
      writeProgressCheckpoint(checkpoint).then(async response => {
        if (response.status === 409) {
          adoptServerProgress(checkpoint, await response.json().catch(() => null));
          return;
        }
        if (!response.ok) return;
        const saved = await response.json().catch(() => null);
        settleProgressCheckpoint(checkpoint, saved);
      }).catch(() => {});
    }

    function renderNowPlaying() {
      const item = nowPlayingItem;
      const host = $("#nowPlaying");
      if (!item) { if (host) host.hidden = true; return; }

      const title = $("#npTitle");
      if (title) {
        title.textContent = item.showTitle && item.seasonNumber != null
          ? `${item.showTitle} — ${item.title}` : item.title;
      }
      const sub = $("#npSub");
      if (sub) {
        sub.textContent = [item.author || item.studio || kindLabel(item.kind),
                           item.narrator ? `Narrated by ${item.narrator}` : "",
                           item.series || ""].filter(Boolean).join(" · ");
      }
      const partLabel = $("#npPartLabel");
      if (partLabel) {
        partLabel.textContent = [playbackContextLabel(), item.year || ""].filter(Boolean).join(" · ");
        partLabel.hidden = false;
      }
      const audiobookControls = $("#npBookProgressControls");
      const legacyReadouts = $("#npLegacySeekReadouts");
      const isAudiobook = item.kind === "audiobook" && nowPlayingMode === "audio";
      if (audiobookControls) audiobookControls.hidden = !isAudiobook;
      if (legacyReadouts) legacyReadouts.hidden = isAudiobook;
      const mobileKind = $("#npMobileKind");
      if (mobileKind) mobileKind.textContent = item.kind === "audiobook" ? "NOW PLAYING · AUDIOBOOK" : `NOW PLAYING · ${mediaLabel(nowPlayingMode).toUpperCase()}`;
      const art = $("#npArt");
      if (art) {
        const src = item.posterURL ? api(item.posterURL) : "";
        art.innerHTML = src ? `<img src="${escapeHTML(src)}" alt="">` : "♪";
        art.setAttribute("aria-label", `Now playing: ${item.title}`);
      }
      renderPartQueue();
      renderSleepTimer();
      onPlayStateChange();
    }

    function onPlayStateChange() {
      const media = npMedia();
      if (!media) return;
      const playing = !media.paused && !media.ended;
      const buffering = playing && nowPlayingMode === "video" && Number(media.readyState || 0) < 3;
      const button = $("#npPlayPause");
      if (button) {
        button.dataset.playing = playing ? "true" : "false";
        button.dataset.buffering = buffering ? "true" : "false";
        button.setAttribute("aria-label", buffering ? "Pause loading video" : playing ? "Pause" : "Play");
        button.setAttribute("aria-pressed", playing ? "true" : "false");
      }
      if (typeof navigator !== "undefined" && "mediaSession" in navigator) {
        navigator.mediaSession.playbackState = fullscreenVideoSession() ? "none" : playing && !buffering ? "playing" : "paused";
      }
      if (selectedBookID) updateBookDetailPlaybackButton();
    }

    // Position within the whole book, in seconds, and the book's total runtime.
    //
    // For a single-file item these are just the media element's own numbers, so
    // every caller works unchanged. For a book they are the sum over the parts
    // plus the offset of the part being played, which is what makes a seek bar
    // mean "where am I in the book" rather than "where am I in this file".
    function bookTimeline() {
      const media = npMedia();
      const part = nowPlayingParts && nowPlayingParts[nowPlayingPartIndex];
      if (!part) {
        return {
          offset: 0,
          total: nowPlayingMode === "video" && nowPlayingItem?.durationSeconds > 0
            ? nowPlayingItem.durationSeconds : (media && media.duration) || 0,
          position: npResumeCheckpoint ? npResumeCheckpoint.position + (npVideoTranscoded ? npVideoOffset : 0) : playbackPosition(media),
          multi: false,
        };
      }
      let offset = 0, total = 0;
      for (let i = 0; i < nowPlayingParts.length; i++) {
        const d = nowPlayingParts[i].durationSeconds || 0;
        if (i < nowPlayingPartIndex) offset += d;
        total += d;
      }
      return {
        offset,
        total: total > 0 ? total : offset + ((media && media.duration) || 0),
        position: offset + (npResumeCheckpoint?.position ?? ((media && media.currentTime) || 0)),
        multi: true,
      };
    }

    // Human "time left". For a book this is the remainder of the whole book,
    // which is the only number a listener can act on; the per-file remainder
    // resets every few minutes and reads as though the book were nearly over.
    function renderEta(tl = bookTimeline()) {
      const eta = $("#npEta");
      if (!eta) return;
      if (!(tl.total > 0) || (!tl.multi && nowPlayingMode !== "audio")) { eta.hidden = true; return; }
      const remaining = Math.max(0, tl.total - tl.position);
      eta.hidden = false;
      eta.textContent = remaining <= 0 ? "Finished" : `${formatTime(remaining)} left`;
    }

    function renderPlaybackProgress(tl) {
      const seek = $("#npSeek");
      const view = nowPlayingItem?.kind === "audiobook" && nowPlayingMode === "audio"
        ? playbackProgressTimeline(tl) : { scope: "book", start: 0, position: tl.position, total: tl.total, section: null };
      // The default bar spans the book. When the listener selects a chapter or
      // file section, the same thumb instead spans only that listening section.
      if (seek && !npSeeking) {
        const ratio = view.total > 0 ? Math.min(Math.max(view.position / view.total, 0), 1) : 0;
        seek.value = String(Math.round(ratio * 1000));
        if (seek.style?.setProperty) seek.style.setProperty("--np-progress", `${(ratio * 100).toFixed(2)}%`);
      }
      const cur = $("#npCur"); if (cur) cur.textContent = formatTime(view.position);
      const dur = $("#npDur"); if (dur) dur.textContent = formatTime(view.total);
      const elapsed = $("#npProgressElapsed"); if (elapsed) elapsed.textContent = formatTime(view.position);
      const progressPercent = $("#npProgressPercent");
      if (progressPercent) {
        const percent = view.total > 0 ? Math.min(100, Math.max(0, view.position / view.total * 100)) : 0;
        const value = `${formatProgressPercent(percent)}%`;
        const scope = view.section ? `of ${view.section.label.toLowerCase()}` : "of the book";
        progressPercent.textContent = value;
        progressPercent.title = `Progress: ${value} ${scope}`;
        progressPercent.setAttribute("aria-label", `Progress: ${value} ${scope}`);
      }
      renderEta(tl);
      renderAudiobookProgressControls(tl, view);
      const partLabel = $("#npPartLabel");
      if (partLabel && nowPlayingItem?.kind === "audiobook") {
        partLabel.textContent = [playbackContextLabel(tl), nowPlayingItem.year || ""].filter(Boolean).join(" · ");
      }
    }

    function onTimeUpdate() {
      const media = npMedia();
      if (!media) return;
      sampleReadTime();
      renderPlaybackProgress(bookTimeline());
      updatePositionState();
      saveProgress(false);
      checkSleepTimer();
    }

    // Move to an absolute position in the book, crossing into another file when
    // the target is past the end of the current one. This is what makes the
    // scrubber and the lock screen agree with each other: iOS reports
    // seekto in book coordinates, and a book-level bar that only ever addressed
    // the current file could not honour that.
    function seekBookTo(seconds) {
      const part = nowPlayingParts && nowPlayingParts[nowPlayingPartIndex];
      const media = npMedia();
      if (!media) return;
      cancelPlaybackAttempt();
      npResumeCheckpoint = null;
      if (!part) {
        if (npVideoTranscoded && nowPlayingItem) {
          const item = nowPlayingItem;
          const shouldPlay = !media.paused;
          const target = Math.max(0, Math.min(seconds, Math.max(0, (item.durationSeconds || seconds + 1) - 1)));
          startPlayback(item, target, true);
          if (!shouldPlay) pausePlayback();
          return;
        }
        media.currentTime = Math.max(0, seconds); onTimeUpdate(); return;
      }
      let offset = 0;
      for (let i = 0; i < nowPlayingParts.length; i++) {
        const d = nowPlayingParts[i].durationSeconds || 0;
        if (seconds < offset + d || i === nowPlayingParts.length - 1) {
          if (i !== nowPlayingPartIndex) {
            const shouldPlay = !media.paused && !media.ended;
            saveProgress(true);
            nowPlayingPartIndex = i;
            cancelPlaybackAttempt();
            npResumeCheckpoint = null;
            media.src = api("/stream/" + nowPlayingParts[i].id);
            const expectedSrc = media.src;
            media.load();
            syncPlaybackRate(media);
            renderNowPlaying();
            renderPlaybackProgress({ ...bookTimeline(), position: seconds });
            updateMediaSession(nowPlayingItem);
            media.addEventListener("loadedmetadata", () => {
              if (media.src !== expectedSrc) return;
              syncPlaybackRate(media);
              media.currentTime = Math.max(0, seconds - offset);
              onTimeUpdate();
            }, { once: true });
            if (shouldPlay) requestPlayback(media);
          } else {
            media.currentTime = Math.max(0, seconds - offset);
            onTimeUpdate();
          }
          return;
        }
        offset += d;
      }
    }

    // Media Session is what puts the player in the iOS Dynamic Island and the
    // lock screen. Three details decide whether that actually looks right:
    //
    //   * artwork, or the island shows a blank square;
    //   * artist/album filled in from the book's own credits, because an
    //     audiobook's useful metadata is the author, the narrator and the
    //     series, and "album" was previously only ever a TV show's title;
    //   * position state in *book* coordinates, so the island's scrubber
    //     addresses the whole book rather than the current file.
    function fullscreenVideoSession() {
      return nowPlayingMode === "video" && !!window.SonderVideoPresentation?.isFullscreen?.();
    }
    function clearCustomMediaSession() {
      const session = navigator.mediaSession;
      session.metadata = null;
      session.playbackState = "none";
      try { session.setPositionState?.(); } catch { /* unsupported */ }
      for (const action of ["play", "pause", "seekbackward", "seekforward", "seekto", "stop"]) {
        try { session.setActionHandler(action, null); } catch { /* unsupported */ }
      }
    }
    function updateMediaSession(item) {
      if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
      // Safari still owns its native Now Playing UI. Fullscreen video does not
      // publish Sonder's audiobook-style metadata, commands or position state.
      if (fullscreenVideoSession()) { clearCustomMediaSession(); return; }
      const artwork = item.posterURL
        ? [{ src: api(item.posterURL), sizes: "512x512", type: "image/jpeg" }]
        : [];
      const credit = [item.author, item.narrator ? `narr. ${item.narrator}` : ""]
        .filter(Boolean).join(" · ");
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: item.title || "",
          artist: credit || item.studio || "",
          album: item.showTitle || item.series || (bookPartLabel() || ""),
          artwork,
        });
      } catch { /* MediaMetadata unsupported */ }
      const handler = (action, fn) => {
        try { navigator.mediaSession.setActionHandler(action, fn); } catch { /* unsupported action */ }
      };
      handler("play", () => { const current = npMedia(); if (current) requestPlayback(current); });
      handler("pause", () => pausePlayback());
      handler("seekbackward", details => skipBy(-((details && details.seekOffset) || 30)));
      handler("seekforward", details => skipBy((details && details.seekOffset) || 30));
      handler("seekto", details => {
        // iOS addresses this in the coordinates setPositionState published, so
        // for a book that is a book position, not a file position.
        if (details && details.seekTime != null) seekBookTo(details.seekTime);
      });
      handler("stop", () => stopPlayback());
    }

    function updatePositionState() {
      if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
      const session = navigator.mediaSession;
      if (fullscreenVideoSession() || !session.setPositionState) return;
      const media = npMedia();
      if (!media) return;
      // A multi-part book is one title to the lock screen, so the scrubber must
      // span the whole book. Without the offset, a 7-hour book at part 140 of
      // 147 reported a 2-minute duration on the lock screen.
      const tl = bookTimeline();
      if (!(tl.total > 0) || !Number.isFinite(tl.total)) return;
      try {
        session.setPositionState({
          duration: tl.total,
          playbackRate: media.playbackRate || 1,
          position: Math.min(Math.max(tl.position, 0), tl.total),
        });
      } catch { /* transient state, safe to skip */ }
    }

    window.SonderMediaPresentationChanged = () => {
      if (nowPlayingItem) updateMediaSession(nowPlayingItem);
      onPlayStateChange();
      updatePositionState();
    };

    function onDocument(event, handler) {
      if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
        document.addEventListener(event, handler);
      }
    }

    // Wire the controller once; `on` tolerates a missing DOM so the pure logic
    // above stays testable outside a browser.
    on("#npPlayPause", "click", () => togglePlay());
    on("#npBack", "click", () => skipBy(-30));
    on("#npFwd", "click", () => skipBy(30));
    on("#npClose", "click", () => stopPlayback());
    on("#npMobileToggle", "click", () => {
      const host = $("#nowPlaying");
      const expanded = !!(host && host.classList && host.classList.contains && host.classList.contains("np-mobile-expanded"));
      setPlayerExpanded(!expanded);
    });
    on("#npSleep", "click", () => {
      const overlay = $("#npSleepOverlay");
      const button = $("#npSleep");
      if (!overlay || !button) return;
      overlay.hidden = !overlay.hidden;
      button.setAttribute("aria-expanded", overlay.hidden ? "false" : "true");
      renderSleepTimer();
      if (!overlay.hidden) $("#npSleepDismiss")?.focus?.({ preventScroll: true });
    });
    on("#npSleepDismiss", "click", () => closeSleepMenu(true));
    // The desktop popover has no backdrop to click, so a click anywhere else
    // closes it.
    onDocument("click", event => {
      const overlay = $("#npSleepOverlay");
      if (!overlay || overlay.hidden) return;
      const target = event.target;
      if (target?.closest?.("#npSleepOverlay, #npSleep")) return;
      closeSleepMenu(false);
    });
    on("#npSleepOverlay", "click", event => {
      if (event.target === $("#npSleepOverlay")) { closeSleepMenu(true); return; }
      const option = event.target.closest?.("[data-np-sleep]");
      if (option) setSleepTimer(option.dataset.npSleep);
    });
    on("#npDetails", "click", () => { if (nowPlayingItem) openDetail(nowPlayingItem.id, true); });
    on("#npAirPlay", "click", () => {
      const media = npMedia();
      // Keep this call synchronous with the tap: Safari requires a direct user
      // gesture to open its native AirPlay destination picker.
      if (media && typeof media.webkitShowPlaybackTargetPicker === "function") {
        try { media.webkitShowPlaybackTargetPicker(); }
        catch { const status = $("#npStatus"); if (status) status.textContent = "AirPlay could not open. Tap the AirPlay icon to try again."; }
      }
    });
    on("#npQueueToggle", "click", () => {
      npQueueOpen = !npQueueOpen;
      renderPartQueue();
    });
    on("#npScopeToggle", "click", () => togglePlaybackScope());
    on("#npTimeToggle", "click", () => togglePlaybackTimeDisplay());
    on("#npQueueList", "click", event => {
      const button = event.target.closest?.("[data-np-part-index]");
      if (!button) return;
      selectBookPart(Number(button.dataset.npPartIndex));
    });
    on("#npArt", "click", () => {
      if (!nowPlayingItem) return;
      if (nowPlayingMode === "audio" && isMobileViewport() && !document.body.classList.contains("np-expanded")) setPlayerExpanded(true);
      else openDetail(nowPlayingItem.id, true);
    });
    on("#npExpand", "click", () => {
      if (nowPlayingMode === "video" && window.SonderVideoPresentation) {
        window.SonderVideoPresentation.present("fullscreen");
        return;
      }
      const host = $("#nowPlaying");
      const button = $("#npExpand");
      if (!host) return;
      const collapsed = host.classList.toggle("np-audio-mode");
      if (button) {
        button.textContent = collapsed ? "⤢" : "⤡";
        button.setAttribute("aria-label", collapsed ? "Show video" : "Hide video and keep playing");
        button.setAttribute("aria-pressed", collapsed ? "false" : "true");
      }
    });
    restoreSavedPlaybackRate();
    on("#npRate", "change", () => {
      const media = npMedia();
      savePlayerPreference("sonder.player.rate", $("#npRate")?.value || "1");
      syncPlaybackRate(media);
      updatePositionState();
    });
    on("#npSeek", "input", event => {
      npSeeking = true;
      const tl = bookTimeline();
      const view = nowPlayingItem?.kind === "audiobook" && nowPlayingMode === "audio"
        ? playbackProgressTimeline(tl) : { start: 0, total: tl.total };
      if (view.total > 0) {
        const target = view.start + (Number(event.target.value) / 1000) * view.total;
        const cur = $("#npCur");
        if (cur) cur.textContent = formatTime(target - view.start);
        if (!npVideoTranscoded) seekBookTo(target);
      }
    });
    on("#npSeek", "change", event => {
      npSeeking = false;
      if (npVideoTranscoded) {
        const tl = bookTimeline();
        if (tl.total > 0) seekBookTo(Number(event.target.value) / 1000 * tl.total);
      }
    });
    on("#npMedia", "timeupdate", () => onTimeUpdate());
    on("#npMedia", "play", () => {
      if (!npResumeCheckpoint) startReadSession();
      onPlayStateChange();
      const status = $("#npStatus");
      if (nowPlayingMode !== "video" && (status?.textContent === playbackPrompt() || status?.textContent === "Reconnecting at your saved position…")) status.textContent = "";
      checkSleepTimer();
    });
    on("#npMedia", "playing", () => {
      window.ProjectAnalytics?.event(nowPlayingMode === "video" ? "video_playing" : "audio_playing");
      const status = $("#npStatus");
      if (status && ["Starting video…", "Buffering video…", "Reconnecting at your saved position…", playbackPrompt()].includes(status.textContent)) status.textContent = "";
      onPlayStateChange();
    });
    on("#npMedia", "waiting", () => {
      if (nowPlayingMode === "video" && !npMedia()?.paused) {
        const status = $("#npStatus");
        if (status) status.textContent = "Buffering video…";
        onPlayStateChange();
      }
    });
    on("#npMedia", "pause", () => {
      if (npPlaybackAttempt?.loading) return;
      cancelPlaybackAttempt();
      const status = $("#npStatus");
      if (status && ["Starting video…", "Buffering video…"].includes(status.textContent)) status.textContent = "";
      sampleReadTime(true);
      onPlayStateChange();
      saveProgress(true);
      persistReadSession(false);
    });
    on("#npMedia", "ended", () => {
      sampleReadTime(true);
      if (npSleepAtPartEnd || npSleepChapterEnd !== null) { finishSleepTimer(); return; }
      // A multi-part book continues into the next file; a single-file item, and
      // the last part of a book, just stop as before.
      if (advanceBookPart()) return;
      onPlayStateChange();
      saveProgress(true);
      if (nowPlayingItem?.kind === "audiobook") persistReadSession(true, true);
    });
    on("#npMedia", "loadedmetadata", () => onTimeUpdate());
    on("#npMedia", "error", () => {
      window.ProjectAnalytics?.event(nowPlayingMode === "video" ? "video_error" : "audio_error");
      const status = $("#npStatus");
      if (npPlaybackAttempt) return; // The active attempt owns recovery and its status.
      if (status) status.textContent = "Playback disconnected. Tap Play to reconnect at your saved position.";
    });
    onDocument("keydown", event => {
      if (!nowPlayingItem) return;
      if (event.key === "Escape" && !$("#npSleepOverlay")?.hidden) {
        event.preventDefault();
        closeSleepMenu(true);
        return;
      }
      const target = event.target;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "SELECT" ||
        target.tagName === "TEXTAREA" || target.isContentEditable);
      if (typing) return;
      if (event.key === "Escape") {
        const host = $("#nowPlaying");
        if (host?.classList?.contains?.("np-mobile-expanded")) {
          event.preventDefault();
          setPlayerExpanded(false);
          return;
        }
      }
      if (event.code === "Space" || event.key === " ") { event.preventDefault(); togglePlay(); }
      else if (event.key === "ArrowLeft") { event.preventDefault(); skipBy(-15); }
      else if (event.key === "ArrowRight") { event.preventDefault(); skipBy(15); }
    });
    onDocument("visibilitychange", () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        sampleReadTime(true);
        saveProgress(true);
        persistReadSession(false);
      }
      if (document.visibilityState === "visible") {
        if (nowPlayingItem) {
          updateMediaSession(nowPlayingItem);
          onPlayStateChange();
          updatePositionState();
        }
        // A tab can stay open for days while the listener continues on a
        // phone. Re-read saved progress before the next Play tap so the tab
        // resumes the newest position instead of its stale one.
        refreshProgressFromServer().then(restorePausedMediaPosition).catch(() => {});
      }
      checkSleepTimer();
    });
    onDocument("pagehide", () => {
      sampleReadTime(true);
      saveProgress(true);
      persistReadSession(false);
    });
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("pageshow", () => {
        if (nowPlayingItem) {
          updateMediaSession(nowPlayingItem);
          onPlayStateChange();
          updatePositionState();
        }
        refreshProgressFromServer().then(restorePausedMediaPosition).catch(() => {});
      });
      window.addEventListener("focus", () => {
        refreshProgressFromServer().catch(() => {});
      });
      window.addEventListener("online", () => replayPendingProgress().catch(() => {}));
    }

    // --- metadata facets (genres / authors / narrators / studios) ----------
    // Facets are scoped to the items in the current tab, so movie genres and
    // book subjects never share one list. Modes with no values are hidden
    // rather than shown as dead buttons.
    const kindByTab = { all:null, movies:"movie", tvshows:"tvShow",
                        documentaries:"documentary", audiobooks:"audiobook",
                        books:"ebook" };
    const EMPTY_HIDABLE_TABS = ["movies", "tvshows", "documentaries", "audiobooks", "books"];
    const MEDIA_LIBRARY_TABS = ["movies", "tvshows", "documentaries", "audiobooks", "books"];

    function populatedLibraryTabs(catalog = items) {
      const populated = new Set(["all", "storage", "optimize"]);
      for (const item of catalog || []) {
        if (!item || item.isPlaceholder) continue;
        const tab = EMPTY_HIDABLE_TABS.find(candidate => kindByTab[candidate] === item.kind);
        if (tab) populated.add(tab);
      }
      return populated;
    }

    function tabIsHidden(tab) {
      if (typeof document === "undefined") return false;
      const button = document.querySelector(`#tabs button[data-tab="${tab}"]`);
      return !!button?.hidden;
    }

    function defaultLibraryTab() {
      const populated = populatedLibraryTabs();
      return MEDIA_LIBRARY_TABS.find(tab => populated.has(tab) && !tabIsHidden(tab)) ||
        MEDIA_LIBRARY_TABS.find(tab => !tabIsHidden(tab)) ||
        (showAllLibraryTab ? "all" : MEDIA_LIBRARY_TABS[0]);
    }

    // Empty media kinds stay configured and available in Settings, but do not
    // occupy the primary navigation by default. Turning the preference off
    // restores every tab so an empty kind can still be opened while it is
    // being configured.
    function applyEmptyLibraryTabs() {
      if (typeof document === "undefined") return false;
      const populated = populatedLibraryTabs();
      let activeTabReset = false;
      for (const button of document.querySelectorAll("#tabs button[data-tab]")) {
        const tab = button.dataset.tab;
        const hide = (tab === "all" && !showAllLibraryTab) ||
          (hideEmptyLibraries && EMPTY_HIDABLE_TABS.includes(tab) && !populated.has(tab));
        button.hidden = hide;
        if (hide) {
          button.setAttribute("aria-hidden", "true");
          button.tabIndex = -1;
          if (activeTab === tab) activeTabReset = true;
        } else {
          button.removeAttribute("aria-hidden");
          button.tabIndex = 0;
        }
      }
      if (activeTabReset) {
        activeTab = defaultLibraryTab();
        openShow = null;
        openSeason = null;
        selectedListID = null;
        currentPage = 1;
        const back = $("#backRow");
        if (back) back.hidden = true;
        const seasons = $("#seasonList");
        if (seasons) seasons.innerHTML = "";
      }
      for (const button of document.querySelectorAll("#tabs button")) {
        button.classList.toggle("active", button.dataset.tab === activeTab);
      }
      return activeTabReset;
    }

    const FACETS = [
      { key: "genres",    label: "Genres" },
      { key: "authors",   label: "Authors" },
      { key: "narrators", label: "Narrators" },
      { key: "series",   label: "Series" },
      { key: "studios",   label: "Studios" },
    ];
    const FACET_LABEL = Object.fromEntries(FACETS.map(f => [f.key, f.label]));
    // Provider bookkeeping that must never surface as a genre.
    const PROVIDER_MARKERS = new Set(["wikipedia", "open-library", "audnexus", "plex", "tmdb", "imdb", "tvdb"]);

    // --- genre taxonomy ------------------------------------------------------
    // Genres arrive as hundreds of near-unique strings ("political science",
    // "political science--philosophy", "science politique--philosophie"), so the
    // Genres row leads with a short list of super-categories and only shows the
    // sub-genres of the one you open. Rules are ordered and the first match
    // wins, so narrow clusters are listed before broad ones. Nothing is thrown
    // away: a value matching no rule falls into "Unsorted" and stays clickable.
    const GENRE_CATEGORIES = [
      { key: "fiction", label: "Fiction & Literature", patterns: [
        /\bfiction/, /\bnovels?\b/, /\bliterature\b/, /\bliterary\b/, /\bpoetry\b/, /\bpoems?\b/,
        /\bdrama\b/, /\bfantasy\b/, /science fiction/, /\bhorror\b/, /\bthriller/, /\bsuspense/,
        /\bmystery\b/, /\bdetective/, /\bcrime\b/, /\bromance\b/, /\badventurous\b/, /\badventure/,
        /\bshort stories\b/, /\bjuvenile\b/, /young adult/, /children's (fiction|stories)/,
        /\bfairy tales\b/, /\bmytholog/, /\bgraphic novels?\b/, /\bcomics?\b/, /\bsatire\b/,
        /\bhumou?r\b/, /\bepic\b/, /\bwestern stories\b/, /\bnonfiction\b|\bnon-fiction\b/,
        /\bmurder\b/, /criticism and interpretation/, /\badaptations?\b/, /ficción juvenil/,
      ]},
      { key: "psychology", label: "Psychology & Self-Help", patterns: [
        /\bpsycholog/, /\bpsychoanaly/, /self-help/, /self-improvement/, /self-esteem/,
        /self-actualization/, /self-care/, /\bmotivat/, /\bbehaviou?r/, /\bemotions?\b/,
        /émotions/, /\bfeelings\b/, /\bsuccess\b/, /\bcoping\b/, /\bmindfulness/, /\bhabits?\b/,
        /neurodiversity/, /\btherapy\b/, /addict/, /substance abuse/, /\bsmoking/, /\bphobias?\b/,
        /\bconsciousness\b/, /\bguilt\b/, /\bshame\b/, /\bpleasure\b/, /brainwashing|brainwash/,
        /\bbrain\b/, /\battitude/, /\bpersonality/, /\bmental health/, /\bstress\b/, /\bhappiness/,
        /\bconscience/, /\baltruism/, /eudaimon|eudaemonics/, /\bfriendship/, /\bautis/,
        /\blistening\b/, /\bmorale\b/, /saddness|sadness/, /\bcharacter\b/, /\bmind\b/,
        /\bcompulsive/, /human behavio/, /\binfluence\b/, /\binterpersonal/,
      ]},
      { key: "philosophy", label: "Philosophy & Religion", patterns: [
        /\bphilosoph/, /\bethic/, /\bmoral/, /\breligion/, /\btheolog/, /\bchristian/, /\bcatholic/,
        /\bprotestant/, /\bbuddh/, /\bhindu/, /\bkrishna/, /\bbhagavad/, /\bbhakti/, /\byoga\b/,
        /\bmeditation/, /\bspiritual/, /\bmetaphysic/, /\bontology\b/, /\bepistemolog/,
        /existential/, /\bvirtues?\b/, /\bvertus\b/, /\bgod\b/, /\bprayer/, /\bcults?\b/,
        /\bwitchcraft/, /society of friends/, /\bquakers?\b/, /\bfaith\b/, /\bbelief\b/,
        /\bidealism/, /materialism/, /\bsublime\b/, /\babsolute\b/, /\bconduct of life\b/,
        /\bself\b/, /\bpostmodern/, /ethik|ethiek/, /\bglaube\b|\bgeloof\b|\bfoi\b/,
        /\bchristendom/, /filozofija|filosofie/, /\bdeterminism/, /\bstoic/, /\bmarxis/,
        /matérialisme|materialisme/,
      ]},
      { key: "history", label: "History & Biography", patterns: [
        /\bhistory\b/, /\bhistorical\b/, /\bbiograph/, /\bautobiograph/, /\bmemoir/, /\bdiaries\b/,
        /world war/, /\bancient\b/, /\bmedieval\b/, /\bantiquit/, /\bcivilization/, /\bcampaigns\b/,
        /\bpresidents\b/, /\bpioneers?\b/, /frontier and pioneer/, /concentration camps/, /\bgenocide/,
        /\bempire\b/, /\bmonarchy\b/, /\b20th century\b/, /\b19th century\b/, /\b18th century\b/,
        /\bnormandy/, /september 11/, /persian gulf war/, /\biraq war/, /\bkorea\b/, /cold war/,
        /\bunited states\b/, /\bdeath and burial\b/, /\bearly works\b/, /avant 1800/,
      ]},
      { key: "politics", label: "Politics, War & Society", patterns: [
        /\bpolitic/, /government/, /\bideolog/, /\bmarxis/, /\bcommunis/, /\bcapitalis/, /\bsocial/,
        /\bsociolog/, /\bculture/, /\bdemocracy/, /\banarchis/, /\bradicalis/, /terroris/,
        /\bpropaganda/, /\bpropoganda/, /public opinion/, /public relations/, /human rights/,
        /\bfeminism/, /\brace\b/, /\bcaste\b/, /\blaw\b/, /\blegal\b/, /\bviolence/, /\bwar\b/,
        /\bmilitary\b/, /\btanks?\b/, /\btank warfare/, /arms control/, /\bnuclear/, /\bbombers?\b/,
        /international relations/, /globali[sz]ation/, /\bimmigration/, /\bpoverty/, /\bjustice\b/,
        /\bpeace\b/, /nonviolence/, /political prisoners/, /\belections?\b/, /\bpolice\b/,
        /forced labor/, /\bslavery/, /\bcolon/, /separatis/, /nationalis/, /\bimperiali/, /état\b/,
        /\bfreedom\b/, /\bequality/, /\bcommunity\b/, /\bwomen\b/, /\bmen\b/, /\bamericans\b/,
        /\bcelebrit/, /\bjournalists?\b/, /\bscientists?\b/, /\bintellectual/, /\bmulticulturalism/,
        /foreign relations/, /\bluddism/,
        /\bpatients?\b/, /\bwidowers?\b/, /\bpersons?\b/, /violência|geweld/, /\bpublicity/,
        /\bstate\b/, /\bdružba|\bdruz ba/, /\bcommunication/,
      ]},
      { key: "business", label: "Business & Economics", patterns: [
        /\bbusiness/, /\beconom/, /\bfinance/, /\bfinancial/, /\binvest/, /\bstocks?\b/, /\bmarkets?\b/,
        /marketing/, /\baccounting/, /\bmanagement/, /\bentrepreneur/, /\bmoney\b/, /\bbanking/,
        /\btrade\b/, /\bvaluation/, /corporations/, /\bprices\b/, /\bretirement/, /leadership/,
        /\bcareer/, /\bsales\b/, /\bportfolio/, /derivative securities/, /interest rates/,
        /\bcash flow/, /\bindustry/, /\bbusinesspeople/, /\bbillionaires/, /\bcommerce/,
        /aktienanalyse/, /börsenhandel/, /finanzbuchhaltung/, /investitionstheorie/,
        /gestion de portefeuille/, /business communication/, /\bbudget/, /\bnegotiat/,
        /\bforecasting/, /\bspeculation/, /financial statements/, /long-term planning/,
      ]},
      { key: "science", label: "Science & Technology", patterns: [
        /\bscience/, /\bscientific/, /\bphysics/, /\bchemistry/, /\bbiolog/, /\bmathematic/,
        /\bstatistics/, /\bgeometry/, /\bmeetkunde/, /\btechnolog/, /\bcomput/, /\bsoftware/,
        /\bprogramming/, /\bdata\b/, /machine learning/, /artificial intelligence/, /\bneural/,
        /\bdeep learning/, /\balgorithm/, /\bnetworks?\b/, /\bsecurity/, /\bdatabase/, /\bjava\b/,
        /\bpython\b/, /\bhtml\b/, /\bunix\b/, /\blinux\b/, /\bmysql/, /\bphp\b/, /operating systems/,
        /\bservlets/, /virtual computer/, /vmware/, /\bcyber/, /rootkits?/, /\bhackers?\b/,
        /\bengineer/, /\bmedicine\b/, /\bmedical\b/, /\bastronom/, /\bevolution\b/, /\becolog/,
        /\benvironment/, /\bnature\b/, /\banimals?\b|\banimales\b/, /\bfoxes\b/, /\bzorros\b/,
        /\bgenetic/, /\bquantum/, /\benergy\b/, /\bcausation/, /\bmatter\b/, /fourth dimension/,
        /extraterrestrial/, /uranium/, /rocket engines/, /propellants/, /computer animation/,
        /\bcs\.[a-z_]/, /\bcom\d{6}/, /\bweb\b/, /internet/, /\bcyberspace/, /\btechnical/, /\bbash\b/,
      ]},
      { key: "lifestyle", label: "Lifestyle, Health & Home", patterns: [
        /\bcooking/, /\bcookery/, /\brecipes/, /\bfood\b/, /\bdiet/, /weight loss/, /\bnutrition/,
        /\bfitness/, /\bexercise/, /physical fitness/, /\bhealth/, /\bhygiene/, /\bgardening/,
        /home economics/, /\bfashion/, /\btravel/, /description and travel/, /\bsports?\b/,
        /\btennis/, /bodybuilding/, /\bwellness/, /\bfamily\b/, /relationships?/, /\bmarriage/,
        /\bparenting/, /man-woman relationships/, /\bhousehold/, /\bentertainment/, /\bhobbies/,
        /\bcrafts/, /\bsurvival\b/, /wilderness/, /\bshoulder/, /wounds and injuries/,
        /rehabilitation/, /occupational therapy/, /\bsleep\b/, /\betiquette/, /\blifestyle/,
        /\btransportation/, /\bhome\b/, /kinesiolog/,
      ]},
      { key: "reference", label: "Reference & Education", patterns: [
        /\bdictionary/, /\bencyclopedia/, /reference/, /\bexaminations/, /study guides/,
        /handbooks/, /\bmanuals/, /\bteaching/, /\beducation/, /\bschools?\b/, /\bcurriculum/,
        /\bstudents?\b/, /study and teaching/, /\blanguage/, /\blinguistic/, /\bwriting/,
        /\bpublishing/, /\bbibliograph/, /\bperiodicals/, /\bsanskrit/, /\benglish\b/, /\bgrammar/,
        /\bvocabulary/, /large type books/, /\bcatalogs?\b/, /\bdirectories/, /\bresearch\b/,
        /\blibrary/, /\bbooksellers/, /collections & anthologies/, /questions, etc/,
        /\bmethods\b/, /pictorial works/, /\bauthors\b/, /\beditors\b/,
      ]},
      { key: "people", label: "People & Characters", patterns: [] },
    ];
    const GENRE_UNSORTED = { key: "unsorted", label: "Unsorted", patterns: [] };
    // Values whose obvious keyword points at the wrong super-category.
    const GENRE_OVERRIDES = new Map([
      ["computer crimes", "science"], ["computer crime", "science"],
      ["true crime", "fiction"], ["war on terrorism, 2001-2009", "politics"],
      ["the future", "politics"], ["the state", "politics"],
      ["database management", "science"], ["catch-22 (heller, joseph)", "fiction"],
    ]);

    // A person's name: "surname, forename, dates" or two to four name-like
    // words. The looser shape is judged only after every genre rule has passed
    // and only when no subject word appears, so "judith butler" is a person but
    // "intellectual life" is not.
    const PERSON_DATED = /^\p{L}[^,]*,\s*\p{L}[^,]*,\s*\d{3,4}/u;
    const PERSON_NAME = /^\p{L}[\p{L}.'-]*(?:\s+\p{L}[\p{L}.'-]*){1,4}$/u;
    const NOT_A_PERSON = /\b(life|times?|reviewed|bestseller|criticism|interpretation|determinism|society|social|politic|philosoph|science|literature|theory|studies|study|analysis|relations|aspects|conditions|development|management|design|construction|planning|policy|change|control|behaviou?r|health|nutrition|education|schools?|staff|picks|library|data|computers?|finance|business|markets?|investment|law|ethic|state|states|future|people|persons?|women|men|children|workers|prisoners|editors|authors?|readers|immigrants|americans|journalists?|scientists?|patients?|celebrit|intellectuals?|motion|pictures?|war|history|culture|religion|art|music|econom|psychology|technolog|systems?|models?|methods?|research|media|press|books?|publishing|language|writing|practices?|services?|industry|government|power|gender|race|class|rights|movements?|groups?|natural|human|world|public|private|modern)\b/i;

    // Which super-category a genre value belongs to.
    // The answer depends only on the label, and the same few hundred labels
    // repeat across the whole catalog, so each one is judged once.
    const genreCategoryByLabel = new Map();
    function genreCategoryFor(label) {
      const value = String(label).toLowerCase();
      let category = genreCategoryByLabel.get(value);
      if (!category) {
        category = classifyGenre(value);
        genreCategoryByLabel.set(value, category);
      }
      return category;
    }
    function classifyGenre(value) {
      const override = GENRE_OVERRIDES.get(value);
      if (override) return override;
      if (/fictitious character/.test(value)) return "people";
      for (const category of GENRE_CATEGORIES) {
        if (category.key === "people") continue;   // judged last, on shape alone
        if (category.patterns.some(re => re.test(value))) return category.key;
      }
      if (PERSON_DATED.test(value)) return "people";
      if (PERSON_NAME.test(value) && !NOT_A_PERSON.test(value)) return "people";
      return GENRE_UNSORTED.key;
    }

    // Titles per super-category, counting each item once however many of its
    // sub-genres share the category.
    function genreCategoryCounts() {
      const counts = new Map();
      for (const item of facetUniverse()) {
        const seen = new Set();
        for (const raw of facetValues(item, "genres")) {
          const label = String(raw).trim();
          if (label) seen.add(genreCategoryFor(label));
        }
        for (const key of seen) counts.set(key, (counts.get(key) || 0) + 1);
      }
      return counts;
    }

    // Values shown before the list is collapsed behind a "+N more" toggle.
    // Book subjects alone can reach several hundred entries, so the chip row
    // wraps onto multiple lines but still needs a lid on it.
    const CHIP_LIMIT = 18;

    let activeFacet = "genres";
    let selectedFacetValues = new Set();
    let facetQuery = "";
    let facetModesSignature = "";
    let chipsExpanded = false;
    // Open super-category in the Genres facet, or null for the category list.
    let genreCategory = null;

    function updateMobileFilterToggle() {
      const button = $("#mobileFilterToggle");
      if (!button) return;
      button.hidden = $("#filterRow")?.hidden !== false;
      const label = FACET_LABEL[activeFacet] || "Filters";
      const count = selectedFacetValues.size;
      $("#mobileFilterLabel").textContent = label;
      $("#mobileFilterCount").textContent = count ? String(count) : "All";
      button.classList.toggle("has-selection", count > 0);
      button.setAttribute("aria-expanded", String(document.body.classList.contains("mobile-filters-open")));
      button.setAttribute("aria-label", `${label} filters, ${count ? `${count} selected` : "all values"}`);
    }

    function facetValues(item, key) {
      switch (key) {
        case "genres": {
          const genres = Array.isArray(item.genres) ? item.genres.filter(Boolean) : [];
          if (genres.length) return genres;
          // Legacy rows kept genres inside tags, mixed with provider markers
          // and people names; strip those rather than label them as genres.
          const people = new Set([item.author, item.narrator]
            .filter(Boolean).map(v => String(v).toLowerCase()));
          return (Array.isArray(item.tags) ? item.tags : []).filter(tag => {
            const label = String(tag || "").trim();
            if (!label) return false;
            const lower = label.toLowerCase();
            return !PROVIDER_MARKERS.has(lower) && !people.has(lower);
          });
        }
        case "authors":   return item.author ? [item.author] : [];
        case "narrators": return item.narrator ? [item.narrator] : [];
        case "series":   return item.series ? [item.series] : [];
        case "studios":   return item.studio ? [item.studio] : [];
        default:          return [];
      }
    }

    // Only the current tab's items contribute facet values and counts.
    function facetUniverse() {
      const kindSel = kindByTab[activeTab] ?? null;
      return items.filter(i => !i.isPlaceholder && (!kindSel || i.kind === kindSel));
    }

    // facet key -> Map(valueLower -> { label, count })
    function facetIndex() {
      const index = new Map();
      for (const facet of FACETS) {
        const values = new Map();
        for (const item of facetUniverse()) {
          const seen = new Set();
          for (const raw of facetValues(item, facet.key)) {
            const label = String(raw).trim();
            if (!label) continue;
            const key = label.toLowerCase();
            if (seen.has(key)) continue;   // count each item once per value
            seen.add(key);
            const entry = values.get(key) || { label, count: 0 };
            entry.count++;
            values.set(key, entry);
          }
        }
        if (values.size) index.set(facet.key, values);
      }
      return index;
    }

    function renderFacets() {
      const host = $("#metadataChips"), modesHost = $("#filterModes"), row = $("#filterRow");
      if (!host || !modesHost || !row) return;

      const index = facetIndex();
      if (!index.has(activeFacet)) activeFacet = index.keys().next().value || "";

      row.hidden = index.size === 0;
      if (!index.size) {
        host.innerHTML = "";
        host.classList.remove("expanded");
        modesHost.innerHTML = "";
        if ($("#chipsFooter")) { $("#chipsFooter").innerHTML = ""; $("#chipsFooter").hidden = true; }
        facetModesSignature = "";
        updateMobileFilterToggle();
        return;
      }

      // Rebuild the mode buttons only when their set or active state changes,
      // so chip clicks don't steal focus from the mode row.
      const signature = [...index.keys()].join(",") + "|" + activeFacet;
      if (signature !== facetModesSignature) {
        modesHost.innerHTML = [...index.keys()].map(key =>
          `<button type="button" data-filter-mode="${key}" class="${key === activeFacet ? "active" : ""}" aria-pressed="${key === activeFacet}">${FACET_LABEL[key] || key}</button>`
        ).join("");
        facetModesSignature = signature;
      }

      const values = index.get(activeFacet);
      for (const key of [...selectedFacetValues]) {
        if (!values.has(key)) selectedFacetValues.delete(key);
      }
      updateMobileFilterToggle();
      const label = (FACET_LABEL[activeFacet] || "values").toLowerCase();
      const search = $("#facetSearch"), clear = $("#facetClear");
      if (search) {
        search.hidden = values.size <= 8;
        search.placeholder = `Find ${label}…`;
        if (!search.hidden && search.value !== facetQuery) search.value = facetQuery;
      }
      if (clear) {
        const n = selectedFacetValues.size;
        clear.hidden = n === 0;
        clear.textContent = n > 1 ? `Clear ${n} filters` : "Clear filter";
      }

      let entries = [...values.entries()];
      if (facetQuery) entries = entries.filter(([, entry]) => entry.label.toLowerCase().includes(facetQuery));
      // Most-used values first: with hundreds of book subjects, the useful
      // ones should not be hidden at the end of a long scroll.
      entries.sort((a, b) => b[1].count - a[1].count || a[1].label.localeCompare(b[1].label));

      // The Genres facet is grouped: level 1 offers the super-categories and
      // level 2 the sub-genres of the one that was opened. A search always
      // spans every category, so a match cannot hide behind a closed one.
      const grouped = activeFacet === "genres" && !facetQuery;
      let listed = entries;
      // Selections the current view would not otherwise list, so an active
      // filter is always visible from wherever it was set.
      let pinned = [];
      let lead = "";

      if (grouped && !genreCategory) {
        const counts = genreCategoryCounts();
        // Only categories this tab actually has values for become buttons.
        const present = new Set(entries.map(([, entry]) => genreCategoryFor(entry.label)));
        const categories = [...GENRE_CATEGORIES, GENRE_UNSORTED].filter(c => present.has(c.key));
        pinned = entries.filter(([key]) => selectedFacetValues.has(key));
        const chips = [
          allChipHTML(),
          ...pinned.map(([key, entry]) => valueChipHTML(key, entry)),
          ...categories.map(category => {
            const count = counts.get(category.key) || 0;
            const active = [...selectedFacetValues].some(key =>
              (values.get(key) && genreCategoryFor(values.get(key).label)) === category.key);
            return `<button type="button" class="chip category${active ? " has-selection" : ""}" data-genre-category="${category.key}" title="Show ${escapeHTML(category.label)} sub-genres">${escapeHTML(category.label)}<span class="chip-count">${count}</span></button>`;
          }),
        ];
        host.classList.remove("expanded");
        host.innerHTML = chips.join("");
        setChipsFooter("");
        return;
      }
      if (grouped) {
        listed = entries.filter(([, entry]) => genreCategoryFor(entry.label) === genreCategory);
        pinned = entries.filter(([key, entry]) =>
          selectedFacetValues.has(key) && genreCategoryFor(entry.label) !== genreCategory);
        const category = [...GENRE_CATEGORIES, GENRE_UNSORTED].find(c => c.key === genreCategory);
        lead = `<button type="button" class="chip back" data-genre-back>‹ ${escapeHTML(category ? category.label : "All genres")}</button>`;
      }

      // Collapse the tail behind a toggle, but never hide a value the user
      // has already selected: a filter you cannot see is a filter you cannot
      // switch off.
      const overflowing = !chipsExpanded && !facetQuery && listed.length > CHIP_LIMIT;
      const shown = overflowing
        ? listed.filter(([key], i) => i < CHIP_LIMIT || selectedFacetValues.has(key))
        : listed;
      const hidden = listed.length - shown.length;

      const chips = [lead, allChipHTML()];
      for (const [key, entry] of [...pinned, ...shown]) chips.push(valueChipHTML(key, entry));
      if (listed.length === 0 && pinned.length === 0) {
        chips.push(`<span class="chips-empty" role="status">No ${label} match “${escapeHTML(facetQuery)}”</span>`);
      }
      const bounded = chipsExpanded && !facetQuery && listed.length > CHIP_LIMIT;
      host.classList.toggle("expanded", bounded);
      host.innerHTML = chips.join("");

      setChipsFooter(hidden > 0
        ? `<button type="button" class="chips-more" data-chips-toggle="more" aria-expanded="false">+${hidden} more</button>`
        : bounded
          ? `<button type="button" class="chips-more" data-chips-toggle="less" aria-expanded="true">Show fewer</button>`
          : "");
    }

    function allChipHTML() {
      const all = selectedFacetValues.size === 0;
      return `<button type="button" class="chip ${all ? "selected" : ""}" data-facet-value="" aria-pressed="${all}">All</button>`;
    }

    function valueChipHTML(key, entry) {
      const selected = selectedFacetValues.has(key);
      return `<button type="button" class="chip ${selected ? "selected" : ""}" data-facet-value="${escapeHTML(entry.label)}" aria-pressed="${selected}" title="${escapeHTML(entry.label)} — ${entry.count} title${entry.count === 1 ? "" : "s"}">${escapeHTML(entry.label)}<span class="chip-count">${entry.count}</span></button>`;
    }

    function setChipsFooter(html) {
      const footer = $("#chipsFooter");
      if (!footer) return;
      footer.innerHTML = html;
      footer.hidden = !html;
    }

    // Delegated handlers: the chip/mode containers persist across re-renders.
    on("#filterModes", "click", event => {
      const button = event.target.closest("[data-filter-mode]");
      if (!button) return;
      activeFacet = button.dataset.filterMode;
      selectedFacetValues.clear();
      facetQuery = "";
      chipsExpanded = false;
      genreCategory = null;
      const search = $("#facetSearch");
      if (search) search.value = "";
      renderFacets();
      render();
      // Focus follows the active mode button after the row is rebuilt.
      $("#filterModes").querySelector("[aria-pressed='true']")?.focus();
    });
    on("#metadataChips", "click", event => {
      const category = event.target.closest("[data-genre-category]");
      if (category) {
        genreCategory = category.dataset.genreCategory;
        chipsExpanded = false;
        renderFacets();
        // The row is rebuilt; land on the back chip that now leads it.
        $("#metadataChips").querySelector("[data-genre-back]")?.focus();
        return;
      }
      if (event.target.closest("[data-genre-back]")) {
        const previous = genreCategory;
        genreCategory = null;
        chipsExpanded = false;
        renderFacets();
        $("#metadataChips").querySelector(`[data-genre-category="${CSS.escape(previous)}"]`)?.focus();
        return;
      }
      const button = event.target.closest("[data-facet-value]");
      if (!button) return;
      const value = button.dataset.facetValue.toLowerCase();
      if (!value) selectedFacetValues.clear();
      else if (selectedFacetValues.has(value)) selectedFacetValues.delete(value);
      else selectedFacetValues.add(value);
      renderFacets();
      render();
      // The chip DOM is rebuilt, so move focus back onto the same value.
      const target = host.querySelector(`[data-facet-value="${CSS.escape(value)}"]`)
                  || host.querySelector('[data-facet-value=""]');
      target?.focus();
    });
    on("#chipsFooter", "click", event => {
      const toggle = event.target.closest("[data-chips-toggle]");
      if (!toggle) return;
      chipsExpanded = toggle.dataset.chipsToggle === "more";
      renderFacets();
      // The footer is rebuilt, so focus the replacement toggle.
      $("#chipsFooter").querySelector("[data-chips-toggle]")?.focus();
    });
    on("#facetSearch", "input", event => {
      facetQuery = event.target.value.trim().toLowerCase();
      renderFacets();
    });
    on("#facetClear", "click", () => {
      selectedFacetValues.clear();
      renderFacets();
      render();
    });

    on("#mobileFilterToggle", "click", () => {
      document.body.classList.toggle("mobile-filters-open");
      updateMobileFilterToggle();
    });
    on("#mobileSearchBtn", "click", event => {
      const header = event.currentTarget.closest("header");
      const opened = header.classList.toggle("mobile-search-open");
      event.currentTarget.setAttribute("aria-expanded", String(opened));
      event.currentTarget.setAttribute("aria-label", opened ? "Hide library search" : "Search library");
      event.currentTarget.title = opened ? "Hide library search" : "Search library";
      if (opened) requestAnimationFrame(() => $("#q").focus());
      else event.currentTarget.focus();
    });

    on("#coverFilter", "change", () => {
      currentPage = 1;
      render();
    });

    function kindLabel(v) {
      return ({ movie:"Movie", tvShow:"TV Show", documentary:"Documentary",
                audiobook:"Audiobook", ebook:"Book", all:"All" })[v] || v;
    }
    function progressFor(id) { return progressByID.get(id) ?? null; }
    function formatProgressPercent(value) {
      const percent = Math.min(100, Math.max(0, Number(value) || 0));
      return percent.toFixed(1);
    }
    // Book-aware progress. A single-file item is its own progress record; a
    // multi-part book is the sum over its parts, because one part's seconds
    // against the whole book's runtime reports a finished book as barely
    // started. Every call site that decides "watched?", "in progress?" or draws
    // a resume bar must use this rather than progressFor(id).
    function progressForItem(item) {
      const parts = partsOf(item);
      if (!parts) return progressByID.get(item.id) ?? null;
      const agg = bookProgress(parts);
      if (!agg.seconds) return null;
      return { itemID: item.id, seconds: agg.seconds, duration: agg.duration,
               updatedAt: agg.updatedAt };
    }
    function isWatched(p, item) {
      if (!p || p.seconds <= 0) return false;
      const dur = p.duration || item.durationSeconds || 0;
      return dur > 0 && p.seconds / dur >= 0.96;
    }
    function inProgress(p, item) {
      if (!p || p.seconds <= 5) return false;
      return !isWatched(p, item);
    }
    function runtimeLabel(item) {
      // A multi-part book is as long as all of its files together. Showing the
      // head part's runtime made a 7.8-hour book read as "2:22".
      const parts = partsOf(item);
      const d = parts ? parts.reduce((n, p) => n + (p.durationSeconds || 0), 0)
                      : item.durationSeconds;
      if (!d || d <= 0) return "";
      return formatTime(d);
    }

    // Collapse same-title copies into one card per title, best copy first.
    // Ranking prefers probed runtime > resolution > format browser-playability.
    const FORMAT_RANK = { mp4:3, m4v:3, mov:3, webm:3, mkv:2, avi:1 };
    function titleHeight(i) {
      // Fall back to a resolution hint embedded in the title ("720p", "1080P").
      const m = (i.title || "").match(/(\d{3,4})\s*p\b/i);
      return m ? parseInt(m[1], 10) : 0;
    }
    function copyHeight(i) {
      return i.probedHeight || titleHeight(i);
    }
    function rankCopy(i) {
      // Resolution dominates: a higher-definition copy is the default even
      // if the low-res one has probe data and the HD one doesn't.
      return copyHeight(i) * 1e8
           + ((i.durationSeconds || 0) > 0 ? 1e6 : 0)
           + (FORMAT_RANK[(i.format||"").toLowerCase()] || 0) * 1e2;
    }
    let dedupEnabled = true;
    const SEARCH_ORDINALS = Object.fromEntries([
      "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth",
      "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth", "seventeenth", "eighteenth", "nineteenth", "twentieth"
    ].map((word, index) => {
      const number = index + 1;
      const suffix = number === 1 ? "st" : number === 2 ? "nd" : number === 3 ? "rd" : "th";
      return [word, `${number}${suffix}`];
    }));
    function normalizedLibrarySearch(value) {
      return foldDiacritics(String(value || "")).toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim().split(/\s+/).map(word => SEARCH_ORDINALS[word] || word).join(" ");
    }
    function matchesLibrarySearch(query, fields) {
      const terms = normalizedLibrarySearch(query).split(/\s+/).filter(Boolean);
      const text = fields.filter(Boolean).map(normalizedLibrarySearch).join(" ");
      return terms.every(term => text.includes(term));
    }

    // Normalizing every summary on each search made typing lag in large
    // libraries, so each item keeps its searchable text until a field changes.
    const itemSearchTexts = new WeakMap();
    function itemSearchText(i) {
      const fields = [i.title, i.subtitle, i.showTitle, i.summary, i.author, i.narrator, i.series];
      const cached = itemSearchTexts.get(i);
      if (cached && cached.fields.every((value, index) => value === fields[index])) return cached.text;
      const text = fields.filter(Boolean).map(normalizedLibrarySearch).join(" ");
      itemSearchTexts.set(i, { fields, text });
      return text;
    }

    function visibleItems() {
      const term = $("#q").value.trim().toLowerCase();
      const watchSel = $("#watched").value;
      let list = items.filter(i => !i.isPlaceholder);
      // Tabs are the kind filter; movies and documentaries remain distinct
      // catalogs even when they share video playback behavior.
      const kindSel = kindByTab[activeTab] ?? null;
      if (kindSel) list = list.filter(i => i.kind === kindSel);
      const coverFilter = $("#coverFilter")?.value || "all";
      if (coverFilter !== "all") {
        list = list.filter(i => i.kind === "audiobook" && (
          coverFilter === "has-cover" ? i.coverAvailable === true
          : coverFilter === "missing-cover" ? i.coverAvailable !== true
          : i.coverAvailable === true && i.coverEmbedded !== true
        ));
      }
      if (selectedFacetValues.size) list = list.filter(i => facetValues(i, activeFacet).some(v => selectedFacetValues.has(String(v).toLowerCase())));
      if (term) {
        const words = normalizedLibrarySearch(term).split(/\s+/).filter(Boolean);
        list = list.filter(i => {
          const text = itemSearchText(i);
          return words.every(word => text.includes(word));
        });
      }
      switch ($("#sort").value) {
        case "year":     list.sort((a,b)=>(b.year||0)-(a.year||0)||a.title.localeCompare(b.title)); break;
        case "duration": list.sort((a,b)=>(b.durationSeconds||0)-(a.durationSeconds||0)); break;
        case "series":   list.sort((a,b)=>(a.series || "").localeCompare(b.series || "") || ((a.seriesNumber || 1e9) - (b.seriesNumber || 1e9)) || a.title.localeCompare(b.title)); break;
        case "recent":   list.sort((a,b)=>{
                           const ua = progressByID.get(a.id)?.updatedAt || "";
                           const ub = progressByID.get(b.id)?.updatedAt || "";
                           return ub.localeCompare(ua) || a.title.localeCompare(b.title);
                         }); break;
        default:         list.sort((a,b)=>a.title.localeCompare(b.title));
      }
      // A multi-part book is ONE card, represented by its head part, whatever
      // the dedup setting is: the trailing files are reachable only through the
      // head, so keeping any other part would orphan the ones before it. This
      // is deliberately client-side -- /api/library stays one row per file,
      // which the native clients rely on for their own part handling.
      if (list.some(i => i.bookGroupID && bookGroupByID.has(i.bookGroupID))) {
        list = list.filter(i => {
          const gid = i.bookGroupID;
          if (!gid || !bookGroupByID.has(gid)) return true;
          return bookGroupByID.get(gid)[0].id === i.id;
        });
      }
      if (dedupEnabled) {
        // Keep the best copy of each (kind,title); default to the highest
        // definition (rankCopy), but a copy with watch progress wins so the
        // user resumes where they left off. Keys are the MERGED group keys
        // (exact + fuzzy roots) so variants like "Good Will Hunting V2"
        // fold into "Good Will Hunting" here too. Groups may have been
        // rebuilt for a different render scope; membership maps always hold.
        const byKey = new Map();
        for (const i of list) {
          const key = itemGroupKey.get(i.id) ?? copyKey(i);
          const prev = byKey.get(key);
          if (!prev) { byKey.set(key, i); continue; }
          const prevP = progressForItem(prev), curP = progressForItem(i);
          const prevActive = inProgress(prevP, prev) || isWatched(prevP, prev);
          const curActive = inProgress(curP, i) || isWatched(curP, i);
          const better = curActive !== prevActive ? curActive
                       : rankCopy(i) > rankCopy(prev);
          if (better) byKey.set(key, i);
        }
        list = Array.from(byKey.values());
      }
      if (watchSel !== "all") {
        list = list.filter(i => watchSel === "watched" ? isWatched(progressForItem(i), i)
                                                       : !isWatched(progressForItem(i), i));
      }
      return list;
    }

    // All copies of each collapsed title, for the edition picker and the
    // per-card copy badge. Groups are rebuilt once per data/progress change
    // (rebuildCopyGroups) instead of rescanning the full catalog per card.
    // Keys normalize punctuation/case and strip embedded release tags so
    // "Tucker: The Man..." / "Tucker The Man..." collapse, as do titles
    // carrying " 1080p BluRay x265" style suffixes.
    let copyGroups = new Map();
    let itemGroupKey = new Map();   // item.id -> merged group key (incl. fuzzy roots)
    const COPY_GROUP_CACHE_KEY = "sonder.copy-groups.v1";
    function foldDiacritics(s) {
      return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    }
    function movieSplitPart(i) {
      if (i.splitPart) return String(i.splitPart).toLowerCase();
      if (i.kind !== "movie" && i.kind !== "documentary") return "";
      const title = String(i.title || "").toLowerCase();
      let m = title.match(/\b(?:part|pt)\s*([ivxlcdm]+|\d+)\b/i);
      if (m) return "part" + m[1].toLowerCase();
      m = title.match(/(?:\b|[^a-z0-9])\(?(\d+)of\d+\)?\s*$/i);
      if (m) return "part" + m[1];
      m = title.match(/(?:^|[\s._-])(cd|disc|disk|dvd)(\d+)\s*$/i);
      if (m) return m[1].toLowerCase() + m[2];
      return "";
    }
    function copyKey(i) {
      // Episode titles recur across shows and seasons (especially "Pilot").
      if (i.kind === "tvShow" && i.showTitle && i.seasonNumber != null && i.episodeNumber != null) {
        const parsedShow = foldDiacritics(i.showTitle).toLowerCase().replace(/\(\d{4}\)/g, "").replace(/[^a-z0-9]/g, "");
        return [i.kind, i.showGroupID || "", parsedShow, i.seasonNumber, i.episodeNumber, i.splitPart || ""].join("\u0000");
      }
      // An audiobook is identified by its book, not by its title text. Two
      // different recordings that share a title and a year (two editions, a book
      // and its abridgement) are two books, and folding them together drops one
      // off the shelf entirely. Parts of one book are already collapsed to its
      // head before this runs, so keying on the group costs nothing.
      if (i.kind === "audiobook" && i.bookGroupID) {
        return [i.kind, i.bookGroupID, i.year || 0].join("\u0000");
      }
      let t = foldDiacritics(i.title || "").toLowerCase();
      t = t.replace(/\b\d{3,4}\s*p\b/gi, "")           // resolution hints
           .replace(/[\[\(\{][^\]\)\}]*[\]\)\}]/g, "")  // any (...) [...] {...} tag group
           .replace(/(?:bluray|webrip|web[- ]?dl|hdtv|hdrip|dvdrip|bdrip|brrip|remux|x265|x264|xvid|hevc|h264|divx|mpeg[- ]?4|10bit|8bit|aac|ddp5|yify|rarbg|mkvcage|s4filmes|proper|repack|unrated)\b/gi, "")
           .replace(/\b(dual|multi|subs?|ws)\b/gi, "")
           .replace(/\bv\d+\b/gi, "")                   // V2 / v3 re-encode tags
           .replace(/[^a-z0-9]+/g, "");
      // A multi-file audiobook's parts share a title and year, but distinct
      // recordings have distinct bookGroupIDs. Keep those recordings separate
      // while still grouping every part of one recording together.
      const bookIdentity = i.kind === "audiobook" && i.bookGroupID ? i.bookGroupID : "";
      return [i.kind, t, i.year || 0, movieSplitPart(i), i.kind === "tvShow" ? (i.showGroupID || i.showTitle || i.id) : "", i.kind === "tvShow" ? (i.seasonNumber ?? "unknown") : "", bookIdentity].join("\u0000");
    }
    // Near-duplicate folding: typos ("007 Jame" vs "007 James"), junk tails
    // ("-1", " a", "-cd1", "800MB"), diacritics (Nausicaa/Nausicaä), and
    // release-tag variants get merged into the same card. Guards keep real
    // sequels/plurals separate: different trailing numbers ("Predator" vs
    // "Predators", "Sherlock Holmes" vs "Holmes 2") or disjoint years never
    // merge. Ratios calibrated on the live catalog (folds verified correct).
    function diceRatio(a, b) {
      if (a === b) return 1;
      if (a.length < 4 || b.length < 4) return 0;
      const A = new Set(), B = new Set();
      for (let i = 0; i < a.length - 1; i++) A.add(a.slice(i, i + 2));
      for (let i = 0; i < b.length - 1; i++) B.add(b.slice(i, i + 2));
      let inter = 0;
      for (const x of A) if (B.has(x)) inter++;
      return 2 * inter / (A.size + B.size);
    }
    const FUZZ_MIN = 0.85;
    function externalMediaKey(i) {
      if (i.kind !== "movie" && i.kind !== "documentary") return "";
      const source = String(i.metadataIDSource || "").trim().toLowerCase();
      const id = String(i.metadataID || "").trim().toLowerCase();
      if (!source || !id) return "";
      // Keep split/disc files separate even when the provider ID is shared.
      return [source, id, movieSplitPart(i)].join("\u0000");
    }
    function copyTitle(k) {
      return k.split("\u0000")[0];
    }
    function numTail(k) {
      const m = copyTitle(k).match(/(\d+|[ivxl]{1,5})$/);
      return m ? m[1] : null;
    }
    function isPluralPair(a, b) {
      // Word-boundary plural: "predator"/"predators". Only when the shorter
      // ends at a whole-token boundary of the longer and the extra letters
      // are just an s/es tail.
      a = copyTitle(a);
      b = copyTitle(b);
      const short = a.length <= b.length ? a : b;
      const long = a.length <= b.length ? b : a;
      return long.startsWith(short) && /^(?:es|s)$/.test(long.slice(short.length));
    }
    // Generic bonus-feature titles: identical across films ("Trailer" under
    // every Featurettes/ dir) but different content. Keys are post-copyKey
    // normalized titles; matching items always get solo cards.
    const GENERIC_EXTRAS = new Set([
      "trailer", "theatricaltrailer", "teaser",
      "deletedscenes", "behindthescenes", "makingof",
      "featurette", "bloopers", "outtakes", "gagreeel",
      "interview", "interviews", "commentary",
    ]);
    const GENERIC_EXTRA_PREFIXES = ["storyboardcomparison"];
    function isGenericExtra(k) {
      const title = k.split("\u0000")[1] || "";
      return GENERIC_EXTRAS.has(title) || GENERIC_EXTRA_PREFIXES.some(prefix => title.startsWith(prefix));
    }
    // A book delivered as many files is ONE book with N parts, not N books.
    // The server already says so on every row: bookGroupID names the book,
    // bookPartIndex orders the file within it, bookPartCount gives the total.
    //
    // This registry is what turns that into something a person can use. Without
    // it a 147-file recording showed a 2-minute runtime on its card (the length
    // of whichever single part the row carried) and pressing play streamed that
    // one part and stopped. The parts are joined here so the card can show the
    // book's real length and the player can walk the whole thing.
    //
    // bookParts holds headPartID -> ordered parts. A single-file book is not in
    // here at all, so every existing code path is untouched for the common case.
    let bookParts = new Map();      // head part id -> [part, part, ...] in order
    let bookGroupByID = new Map();  // bookGroupID  -> [part, part, ...] in order

    function partOrder(a, b) {
      const ia = Number(a.bookPartIndex) || 0, ib = Number(b.bookPartIndex) || 0;
      if (ia !== ib) return ia - ib;
      // Equal or missing index: fall back to runtime so the order is at least
      // stable, then to id so it is deterministic.
      const da = a.durationSeconds || 0, db = b.durationSeconds || 0;
      if (da !== db) return da - db;
      return String(a.id).localeCompare(String(b.id));
    }

    function rebuildBookGroups() {
      bookParts = new Map();
      bookGroupByID = new Map();
      for (const i of items) {
        if (i.isPlaceholder || i.kind !== "audiobook" || !i.bookGroupID) continue;
        let g = bookGroupByID.get(i.bookGroupID);
        if (!g) { g = []; bookGroupByID.set(i.bookGroupID, g); }
        g.push(i);
      }
      for (const [groupID, parts] of bookGroupByID) {
        if (parts.length < 2) { bookGroupByID.delete(groupID); continue; }
        parts.sort(partOrder);
        bookParts.set(parts[0].id, parts);
      }
    }

    // partsOf returns the ordered files of the book an item belongs to, or null
    // for a book that is a single file (and for anything that is not a book).
    function partsOf(item) {
      if (!item || item.kind !== "audiobook") return null;
      return bookParts.get(item.id) || null;
    }

    function seriesTextKey(value) {
      return foldDiacritics(String(value || "").trim()).toLowerCase();
    }

    function isSeriesList(list) {
      return (list?.tags || []).some(tag => seriesTextKey(tag) === "series");
    }

    function seriesPositionDetails(book) {
      for (const raw of [book?.seriesPosition, book?.seriesNumber]) {
        if (raw == null || String(raw).trim() === "") continue;
        const label = String(raw).trim().replace(/^(?:book|part|#)\s*/i, "");
        const match = label.match(/^(\d+(?:\.\d+)?)(?:\s*([a-z]))?$/i);
        if (!match) continue;
        const value = Number(match[1]);
        if (Number.isFinite(value) && value > 0) return { value, suffix: (match[2] || "").toLowerCase(), label };
      }
      return null;
    }

    function seriesWorkKey(book) {
      const title = seriesTextKey(book?.title).replace(/[^a-z0-9]+/g, "");
      if (!title) return `item:${book?.id || ""}`;
      return `work:${seriesTextKey(book?.author)}\u0000${title}`;
    }

    function uniqueSeriesBooks(source) {
      const byWork = new Map();
      for (const book of source || []) {
        if (!book || !["audiobook", "ebook"].includes(book.kind) || book.isPlaceholder) continue;
        const key = seriesWorkKey(book);
        const existing = byWork.get(key);
        if (!existing) {
          byWork.set(key, book);
          continue;
        }
        const existingPosition = seriesPositionDetails(existing);
        const candidatePosition = seriesPositionDetails(book);
        const existingPart = Number(existing.bookPartIndex) || 0;
        const candidatePart = Number(book.bookPartIndex) || 0;
        if ((!existingPosition && candidatePosition) || (candidatePart > 0 && (existingPart <= 0 || candidatePart < existingPart))) {
          byWork.set(key, book);
        }
      }
      return [...byWork.values()];
    }

    function compareSeriesBooks(a, b) {
      const ap = seriesPositionDetails(a), bp = seriesPositionDetails(b);
      if (ap && bp) {
        const position = ap.value - bp.value || ap.suffix.localeCompare(bp.suffix);
        if (position) return position;
      } else if (ap || bp) {
        return ap ? -1 : 1;
      }
      return String(a.title || "").localeCompare(String(b.title || ""), undefined, { numeric: true, sensitivity: "base" }) ||
        String(a.id || "").localeCompare(String(b.id || ""));
    }

    // A list tagged "series" is the manual source of truth for a reading order.
    // It lets people fix incomplete or incorrect file metadata without changing
    // media files; the saved list order drives Previous/Next on each book page.
    function resolveBookSeries(item, sourceItems = items, savedLists = lists) {
      if (!item || !["audiobook", "ebook"].includes(item.kind)) return [];
      const targetKey = seriesWorkKey(item);
      const byID = new Map((sourceItems || []).map(book => [book.id, book]));
      const contexts = [];
      for (const list of savedLists || []) {
        if (!isSeriesList(list)) continue;
        const listed = Array.isArray(list.items) && list.items.length
          ? list.items.map(entry => entry?.item || entry)
          : (list.itemIDs || []).map(id => byID.get(id)).filter(Boolean);
        const books = uniqueSeriesBooks(listed);
        const index = books.findIndex(book => seriesWorkKey(book) === targetKey);
        if (index < 0) continue;
        contexts.push({
          name: String(list.name || "Book series").trim(), mode: "list", ordered: true,
          books, index, count: books.length, position: index + 1,
          previous: books[index - 1] || null, next: books[index + 1] || null,
        });
      }

      const name = String(item.series || "").trim();
      const key = seriesTextKey(name);
      if (key) {
        const books = uniqueSeriesBooks((sourceItems || []).filter(book => seriesTextKey(book.series) === key))
          .sort(compareSeriesBooks);
        const index = books.findIndex(book => seriesWorkKey(book) === targetKey);
        if (index >= 0 && !contexts.some(context => seriesTextKey(context.name) === key)) {
          const positions = books.map(seriesPositionDetails);
          const positionKeys = positions.map(position => position ? `${position.value}:${position.suffix}` : "");
          const ordered = positionKeys.every(Boolean) && new Set(positionKeys).size === books.length;
          const currentPosition = positions[index];
          contexts.push({
            name, mode: "metadata", ordered, books, index, count: books.length,
            position: currentPosition?.label || "",
            previous: ordered ? (books[index - 1] || null) : null,
            next: ordered ? (books[index + 1] || null) : null,
          });
        }
      }
      return contexts;
    }

    function readingRecordID(item) {
      return item?.kind === "audiobook" ? readingBookID(item) : (item?.id || "");
    }

    function formatReadDuration(seconds) {
      const total = Math.max(0, Math.floor(Number(seconds) || 0));
      const days = Math.floor(total / 86400);
      const hours = Math.floor((total % 86400) / 3600);
      const minutes = Math.floor((total % 3600) / 60);
      if (days) return `${days}d${hours ? ` ${hours}h` : ""}`;
      if (hours) return `${hours}h${minutes ? ` ${minutes}m` : ""}`;
      if (minutes) return `${minutes}m`;
      return `${total}s`;
    }

    function readHistoryHTML(record) {
      const runs = record?.reads || [];
      if (!runs.length) return "";
      const rows = [...runs].reverse().slice(0, 10).map(run => {
        const started = new Date(run.startedAt);
        const completed = run.completedAt ? new Date(run.completedAt) : null;
        const span = completed ? Math.max(0, (completed - started) / 1000) : null;
        const speed = run.activeSeconds > 0 ? run.mediaSeconds / run.activeSeconds : 0;
        const elapsed = completed ? `Finished in ${formatReadDuration(span)}` : `In progress · started ${started.toLocaleDateString()}`;
        const speedLabel = speed > 0 ? ` · ${speed.toFixed(2).replace(/0+$/, "").replace(/\.$/, "")}× average speed` : "";
        return `<li><strong>${elapsed}</strong><span>${formatReadDuration(run.activeSeconds)} listening${speedLabel}</span></li>`;
      }).join("");
      return `<section class="book-read-history"><h3>Listening history</h3><ol>${rows}</ol></section>`;
    }

    function isSameBook(a, b) {
      return !!a && !!b && !!a.bookGroupID && a.bookGroupID === b.bookGroupID;
    }

    // A book's progress is the sum over its parts, against the sum of their
    // runtimes. Reporting one part's seconds against the whole book's duration
    // would show a finished book as 0.5% listened.
    function bookProgress(parts) {
      let seconds = 0, duration = 0, updatedAt = "";
      for (const p of parts) {
        duration += p.durationSeconds || 0;
        const rec = progressByID.get(p.id);
        if (!rec) continue;
        seconds += rec.seconds || 0;
        if ((rec.updatedAt || "") > updatedAt) updatedAt = rec.updatedAt || "";
      }
      return { seconds, duration, updatedAt };
    }

    // A listener can jump around a book. Resume the most recently played part,
    // not the first earlier part they left unfinished; if that part completed,
    // continue with the next unfinished one. Older records without timestamps
    // retain the original first-incomplete fallback.
    function resumePartIndex(parts) {
      const unfinished = i => {
        const rec = progressByID.get(parts[i].id);
        if (!rec) return true;
        const dur = rec.duration || parts[i].durationSeconds || 0;
        return !(dur > 0 && rec.seconds / dur >= 0.96);
      };
      let latestIndex = -1;
      let latestUpdated = "";
      for (let i = 0; i < parts.length; i++) {
        const rec = progressByID.get(parts[i].id);
        if (rec?.seconds > 5 && rec.updatedAt && rec.updatedAt > latestUpdated) {
          latestIndex = i;
          latestUpdated = rec.updatedAt;
        }
      }
      if (latestIndex >= 0) {
        if (unfinished(latestIndex)) return latestIndex;
        for (let i = latestIndex + 1; i < parts.length; i++) if (unfinished(i)) return i;
      }
      for (let i = 0; i < parts.length; i++) {
        const rec = progressByID.get(parts[i].id);
        if (!rec || rec.seconds <= 5) continue;
        if (unfinished(i)) return i;
      }
      const firstUnfinished = parts.findIndex((_, i) => unfinished(i));
      return firstUnfinished >= 0 ? firstUnfinished : 0;
    }

    function rebuildCopyGroups() {
      listIndexGeneration++;
      rebuildBookGroups();
      copyGroups = new Map();
      const extrasGroups = new Map();  // generic bonus-feature titles: never merged
      const yearsByKey = new Map();
      for (const i of items) {
        if (i.isPlaceholder) continue;
        const k = copyKey(i);
        if (i.year) {
          let years = yearsByKey.get(k);
          if (!years) { years = new Set(); yearsByKey.set(k, years); }
          years.add(i.year);
        }
        if (isGenericExtra(k)) {
          // "Trailer" / "Deleted Scenes" from different films share a key but
          // are different content — one card per item.
          const solo = k + "\u0000" + i.id;
          if (!copyGroups.has(solo)) copyGroups.set(solo, []);
          copyGroups.get(solo).push(i);
          extrasGroups.set(solo, true);
          continue;
        }
        if (!copyGroups.has(k)) copyGroups.set(k, []);
        copyGroups.get(k).push(i);
      }
      // Union-find over near-identical keys (per kind), only for kinds with
      // meaningful dupes (movies/documentaries). TV uses exact keys only —
      // episode codes make fuzzy keys unreliable.
      // A packed-number episode with an explicit duplicate filename suffix
      // joins its unsuffixed sibling only when that sibling actually exists
      // in the same show/season. All files remain in the version picker.
      for (const [key, group] of [...copyGroups]) {
        const sample = group[0];
        if (sample.kind !== "tvShow" || sample.episodeNumber != null || !/^\d{3,4}\s*-/.test(sample.title || "")) continue;
        const baseTitle = sample.title.replace(/-\d+$/, "");
        if (baseTitle === sample.title) continue;
        const baseKey = copyKey({...sample, title:baseTitle});
        if (baseKey !== key && copyGroups.has(baseKey)) {
          copyGroups.get(baseKey).push(...group);
          copyGroups.delete(key);
        }
      }
      const kinds = new Set();
      for (const k of copyGroups.keys()) kinds.add(k.split("\u0000")[0]);
      const parent = new Map();
      const find = (k) => {
        let r = k;
        while (parent.get(r) !== r) r = parent.get(r);
        parent.set(k, r);
        return r;
      };
      const emptyYears = new Set();
      const yearCache = (kind, key) => yearsByKey.get(kind + "\u0000" + key) || emptyYears;
      for (const kind of kinds) {
        if (kind !== "movie" && kind !== "documentary") continue;
        const keys = [...copyGroups.keys()].filter(k => k.startsWith(kind + "\u0000"))
          .map(k => k.slice(kind.length + 1))
          .filter(t => !extrasGroups.has(kind + "\u0000" + t))
          .sort();
        for (const k of keys) parent.set(k, k);
        // A provider ID is authoritative for movies/documentaries. This also
        // joins a correctly tagged copy to a differently named copy of the
        // same title, while preserving separate split/disc parts.
        const externalRoots = new Map();
        for (const k of keys) {
          const group = copyGroups.get(kind + "\u0000" + k);
          const external = externalMediaKey(group?.[0]);
          if (!external) continue;
          const first = externalRoots.get(external);
          if (first && first !== k) {
            const ra = find(first), rb = find(k);
            if (ra !== rb) parent.set(rb, ra);
          } else {
            externalRoots.set(external, k);
          }
        }
        for (let i = 0; i < keys.length; i++) {
          for (let j = i + 1; j < Math.min(i + 6, keys.length); j++) {
            const a = keys[i], b = keys[j];
            if (Math.abs(a.length - b.length) > 3) continue;
            if (diceRatio(a, b) < FUZZ_MIN) continue;
            if (isPluralPair(a, b)) continue;              // Predator/Predators
            const ta = numTail(a), tb = numTail(b);
            if ((ta && !tb) || (tb && !ta)) continue;      // sequel guard
            if (ta && tb && ta !== tb) continue;
            const ya = yearCache(kind, a), yb = yearCache(kind, b);
            if (ya.size && yb.size && ![...ya].some(y => yb.has(y))) continue;
            // Identity suffixes (year/part) must agree even for fuzzy titles.
            if (a.slice(a.indexOf("\u0000")) !== b.slice(b.indexOf("\u0000"))) continue;
            const ra = find(a), rb = find(b);
            if (ra === rb) continue;
            const root = a.length <= b.length ? ra : rb;
            parent.set(ra, root); parent.set(rb, root);
          }
        }
        // Re-point every group key to its merged root bucket.
        // Solo extras cards bypass the union entirely. Keys of other kinds
        // are identity-mapped: find() only knows this kind's union, and
        // letting other kinds fall through would collapse each of them into
        // a single "<kind> undefined" bucket.
        itemGroupKey = new Map();
        for (const k of [...copyGroups.keys()]) {
          if (extrasGroups.has(k)) {
            for (const it of copyGroups.get(k)) itemGroupKey.set(it.id, k);
            continue;
          }
          const kindx = k.split("\u0000")[0], t = k.slice(kindx.length + 1);
          if (kindx !== kind) {
            for (const it of copyGroups.get(k)) itemGroupKey.set(it.id, k);
            continue;
          }
          const root = find(t);
          const rk = kindx + "\u0000" + root;
          if (root !== t) {
            if (!copyGroups.has(rk)) copyGroups.set(rk, []);
            copyGroups.get(rk).push(...copyGroups.get(k));
            copyGroups.delete(k);
          }
          for (const it of copyGroups.get(rk) || []) itemGroupKey.set(it.id, rk);
        }
      }
      sortCopyGroups();
    }

    function sortCopyGroups() {
      for (const group of copyGroups.values()) {
        group.sort((a,b) => {
          const pa = progressForItem(a), pb = progressForItem(b);
          const aa = inProgress(pa,a)||isWatched(pa,a), ab = inProgress(pb,b)||isWatched(pb,b);
          if (aa !== ab) return aa ? -1 : 1;
          return rankCopy(b) - rankCopy(a);
        });
      }
      // Build membership once after every kind has been merged. Reinitializing
      // it inside each kind's loop loses previous movie/documentary merges.
      itemGroupKey = new Map();
      for (const [key, group] of copyGroups) {
        for (const item of group) itemGroupKey.set(item.id, key);
      }
    }

    // Fuzzy copy matching is intentionally thorough, but its result only
    // changes when the catalog generation changes. Cache the compact
    // itemID -> merged-group map so a normal reload can rebuild the Maps in a
    // linear pass instead of repeating all fuzzy comparisons.
    function restoreCopyGroups(etag) {
      if (!etag || typeof localStorage === "undefined") return false;
      try {
        const cached = JSON.parse(localStorage.getItem(COPY_GROUP_CACHE_KEY) || "null");
        if (!cached || cached.etag !== etag || !Array.isArray(cached.entries)) return false;
        const expected = items.reduce((count, item) => count + (item.isPlaceholder ? 0 : 1), 0);
        const membership = new Map(cached.entries);
        if (membership.size !== expected) return false;

        const nextGroups = new Map();
        for (const item of items) {
          if (item.isPlaceholder) continue;
          const groupKey = membership.get(item.id);
          if (!groupKey) return false;
          if (!nextGroups.has(groupKey)) nextGroups.set(groupKey, []);
          nextGroups.get(groupKey).push(item);
        }
        itemGroupKey = membership;
        copyGroups = nextGroups;
        sortCopyGroups();
        return true;
      } catch (_) {
        return false;
      }
    }

    function cacheCopyGroups(etag) {
      if (!etag || typeof localStorage === "undefined") return;
      const save = () => {
        try {
          localStorage.setItem(COPY_GROUP_CACHE_KEY, JSON.stringify({
            etag,
            entries: [...itemGroupKey.entries()],
          }));
        } catch (_) {
          // Storage can be disabled or full; the uncached path remains valid.
        }
      };
      if (typeof requestIdleCallback === "function") requestIdleCallback(save, { timeout: 2000 });
      else setTimeout(save, 0);
    }
    function copiesOf(item) {
      const gk = itemGroupKey.get(item.id);
      if (gk) {
        const g = copyGroups.get(gk);
        if (g && g.length) return g;
      }
      return copyGroups.get(copyKey(item)) ?? [item];
    }

    function mainPageEntries(list) {
      const visibleIDs = new Set(list.map(i => i.id));
      const shows = buildShowGroups().filter(show => [...show.seasons.values()].some(eps =>
        eps.some(ep => copiesOf(ep).some(copy => visibleIDs.has(copy.id)))));
      return [...list.filter(i => i.kind !== "tvShow"),
        ...shows.map(show => ({ title: show.name, show }))]
        .sort((a, b) => a.title.localeCompare(b.title));
    }

    function bookmarkIconMarkup(bookmarked) {
      return bookmarked
        ? `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" width="20" height="20"><path fill-rule="evenodd" d="M6.32 2.577a49.255 49.255 0 0 1 11.36 0c1.497.174 2.57 1.46 2.57 2.93V21a.75.75 0 0 1-1.085.67L12 18.089l-7.165 3.583A.75.75 0 0 1 3.75 21V5.507c0-1.47 1.073-2.756 2.57-2.93Z" clip-rule="evenodd"/></svg>`
        : `<svg fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" aria-hidden="true" width="20" height="20"><path stroke-linecap="round" stroke-linejoin="round" d="M17.593 3.322c1.1.128 1.907 1.077 1.907 2.185V21L12 17.25 4.5 21V5.507c0-1.108.806-2.057 1.907-2.185a48.507 48.507 0 0 1 11.186 0Z"/></svg>`;
    }

    function listEntryBookmarkHTML(item) {
      if (item?.isPlaceholder || !["audiobook", "ebook"].includes(item?.kind)) return "";
      const itemID = readingRecordID(item);
      if (!itemID) return "";
      const title = item.title || "book";
      const bookmarked = readingState.queue.includes(itemID);
      const label = bookmarked ? `Remove ${title} from bookmarks` : `Bookmark ${title}`;
      return `<button type="button" class="card-bookmark list-entry-bookmark" data-action="toggle-reading-queue" data-id="${escapeHTML(itemID)}" data-book-title="${escapeHTML(title)}" aria-pressed="${bookmarked}" aria-label="${escapeHTML(label)}" title="${escapeHTML(label)}">${bookmarkIconMarkup(bookmarked)}</button>`;
    }

    function syncCardBookmark(button, bookmarked = readingState.queue.includes(button.dataset.id)) {
      const title = button.dataset.bookTitle || "book";
      const label = bookmarked ? `Remove ${title} from bookmarks` : `Bookmark ${title}`;
      button.setAttribute("aria-pressed", String(bookmarked));
      button.setAttribute("aria-label", label);
      button.title = label;
      button.innerHTML = bookmarkIconMarkup(bookmarked);
    }

    function refreshBookmarkButtons() {
      document.querySelectorAll(".card-bookmark").forEach(button => syncCardBookmark(button));
    }

    // Browsers may prefetch an entire horizontal shelf. Keep NAS artwork
    // requests bounded and put the covers closest to the viewport first.
    const coverQueue = new Set();
    let coverRequests = 0;
    let coverObserver = null;
    const knownCovers = new WeakSet();
    function pumpCoverQueue() {
      if (navigator.onLine === false) return;
      const pending = [...coverQueue].filter(image => {
        if (!image.isConnected) { coverQueue.delete(image); return false; }
        return true;
      }).sort((a, b) => {
        const distance = image => {
          const rect = image.getBoundingClientRect();
          return Math.max(0, -rect.bottom, rect.top - window.innerHeight) + Math.max(0, -rect.right, rect.left - window.innerWidth);
        };
        return distance(a) - distance(b);
      });
      while (coverRequests < 4 && pending.length) {
        const image = pending.shift();
        coverQueue.delete(image);
        coverObserver?.unobserve(image);
        coverRequests++;
        let requestTimer;
        const done = success => {
          clearTimeout(requestTimer);
          image.removeEventListener("load", loaded);
          image.removeEventListener("error", failed);
          coverRequests--;
          image.dataset.coverFailed = String(!success);
          if (!success && !image.dataset.coverRetried) {
            image.dataset.coverRetried = "1";
            setTimeout(() => {
              if (!image.isConnected) return;
              // Re-enter the viewport queue rather than retry offscreen art.
              image.removeAttribute("src");
              coverObserver ? coverObserver.observe(image) : coverQueue.add(image);
              pumpCoverQueue();
            }, 1500);
          }
          pumpCoverQueue();
        };
        const loaded = () => done(true);
        const failed = () => done(false);
        image.addEventListener("load", loaded, { once:true });
        image.addEventListener("error", failed, { once:true });
        requestTimer = setTimeout(() => {
          done(false);
          image.removeAttribute("src");
        }, 15000);
        image.loading = "eager";
        image.decoding = "async";
        const url = image.dataset.coverSrc;
        image.src = image.dataset.coverRetried ? `${url}${url.includes("?") ? "&" : "?"}coverRetry=1` : url;
      }
    }
    function observeCovers(root) {
      const images = root.matches?.("img[data-cover-src]") ? [root] : [...(root.querySelectorAll?.("img[data-cover-src]") || [])];
      for (const image of images) {
        if (knownCovers.has(image)) continue;
        knownCovers.add(image);
        if (coverObserver) coverObserver.observe(image);
        else coverQueue.add(image);
      }
      pumpCoverQueue();
    }
    if (typeof IntersectionObserver !== "undefined") {
      coverObserver = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) coverQueue.add(entry.target);
          else coverQueue.delete(entry.target);
        }
        pumpCoverQueue();
      }, { rootMargin:"120px" });
    }
    if (typeof MutationObserver !== "undefined") {
      new MutationObserver(records => {
        for (const record of records) for (const node of record.addedNodes) observeCovers(node);
      }).observe(document.body, { childList:true, subtree:true });
      observeCovers(document.body);
      window.addEventListener("online", pumpCoverQueue);
    }

    function cardHTML(item, opts = {}) {
      const p = progressForItem(item);
      const watched = isWatched(p, item);
      const pct = (() => {
        if (!p || p.seconds <= 0) return 0;
        const dur = p.duration || item.durationSeconds || 0;
        return dur > 0 ? Math.min(100, p.seconds / dur * 100) : 0;
      })();
      const poster = item.posterURL
        ? `<img class="poster" data-cover-src="${api(item.posterURL)}" alt="" loading="lazy">`
        : "";
      const copies = opts.copyCount != null ? opts.copyCount : (dedupEnabled ? copiesOf(item).length : 1);
      const h = copies > 1 ? copyHeight(item) : 0;
      const qualityBit = h ? (h >= 2160 ? "4K" : h + "p") : "";
      const parts = partsOf(item);
      const bookContext = item.kind === "audiobook" ? [item.author, item.series, item.seriesNumber ? `#${item.seriesNumber}` : ""].filter(Boolean).join(" · ") : "";
      // A book delivered as many files says so, so the runtime is not read as a
      // 2-minute book. "147 files" is the honest description of the media.
      const partsBit = parts ? `${parts.length} files` : "";
      const metaBits = [bookContext, item.year || "", runtimeLabel(item), partsBit, qualityBit].filter(Boolean).join(" • ");
      const badge = watched
        ? `<span class="badge watched">${item.kind === "audiobook" ? "FINISHED" : "WATCHED"}</span>`
        : (pct > 0 ? `<span class="badge unwatched">${formatProgressPercent(item.kind === "audiobook" ? pct : 100-pct)}% ${item.kind === "audiobook" ? "LISTENED" : "LEFT"}</span>` : "");
      const card = `
      <button class="card" data-id="${item.id}" data-action="open-detail"
              aria-label="${escapeHTML(item.title)}${metaBits ? ", " + metaBits : ""}">
        <div class="frame">
          ${item.kind === "audiobook" ? `<span class="book-cover-fallback" aria-hidden="true">${escapeHTML((item.title || "A").slice(0,1).toUpperCase())}</span>` : ""}
          ${poster}
          <span class="play-glyph" aria-hidden="true">▶</span>
          ${badge}
          ${pct > 0 ? `<span class="bar"><i style="width:${pct}%"></i></span>` : ""}
        </div>
        <h3>${escapeHTML(opts.showTitle ? (item.showTitle || item.title) : item.title)}</h3>
        <p class="meta">${escapeHTML(item.kind === "audiobook" ? [item.author, runtimeLabel(item)].filter(Boolean).join(" · ") : metaBits || kindLabel(item.kind))}</p>
        ${item.kind === "audiobook" && item.narrator ? `<p class="book-card-narrator">Read by ${escapeHTML(item.narrator)}</p>` : ""}
      </button>`;
      if (!item.isPlaceholder && ["audiobook", "ebook"].includes(item.kind)) {
        const recordID = readingRecordID(item);
        const bookmarked = readingState.queue.includes(recordID);
        const label = bookmarked ? `Remove ${item.title} from bookmarks` : `Bookmark ${item.title}`;
        return `<div class="book-card-wrap">${card}<button type="button" class="card-bookmark" data-action="toggle-reading-queue" data-id="${escapeHTML(recordID)}" data-book-title="${escapeHTML(item.title)}" aria-pressed="${bookmarked}" aria-label="${escapeHTML(label)}" title="${escapeHTML(label)}">${bookmarkIconMarkup(bookmarked)}</button></div>`;
      }
      return card;
    }

    const PAGE_SIZE = 200;
    let currentPage = 1;
    let activeTab = "all";
    let openShow = null; // show name when drilled into a TV show
    let openSeason = null;
    let selectedMovieID = null;
    let movieDetailCollapsed = true;
    let movieShelfExpanded = false;
    let libraryShelfLimit = 96;
    let audiobookFiltersExpanded = false;

    function listeningShelves(source) {
      const continuing = source.filter(item => inProgress(progressForItem(item), item))
        .sort((a,b) => String(progressForItem(b)?.updatedAt || "").localeCompare(String(progressForItem(a)?.updatedAt || "")) || (a.title || "").localeCompare(b.title || "")).slice(0,8);
      const bookmarked = source.filter(item => readingState.queue.includes(readingRecordID(item)) && !inProgress(progressForItem(item), item) && !isWatched(progressForItem(item), item)).slice(0,8);
      return { continuing, bookmarked };
    }

    function audiobookDownloadsMarkup(item) {
      const parts = partsOf(item) || [item];
      return `<details class="book-downloads"><summary>Download audio files</summary><p>Save the original audio to Files or your computer, then open it in a compatible player. This does not make the browser player available offline.</p><ul>${parts.map((part, index) => `<li><a href="${escapeHTML(api('/api/audiobooks/' + encodeURIComponent(part.id) + '/download'))}">Download ${parts.length > 1 ? `part ${index + 1}` : 'audio'} · ${escapeHTML(part.title || item.title)}</a></li>`).join('')}</ul></details>`;
    }

    function listeningCardHTML(item) {
      const progress = progressForItem(item);
      const duration = Number(progress?.duration) || Number(item.durationSeconds) || 0;
      const seconds = Math.min(duration, Math.max(0, Number(progress?.seconds) || 0));
      const percent = duration > 0 ? Math.min(100, seconds / duration * 100) : 0;
      const remaining = Math.max(0, duration - seconds);
      const left = duration > 0 ? `${Math.floor(remaining/3600)}h ${Math.floor(remaining%3600/60)}m left` : "Listening in progress";
      return `<article class="listening-card"><button type="button" class="listening-art" data-action="open-detail" data-id="${escapeHTML(item.id)}" aria-label="Details for ${escapeHTML(item.title)}">${item.posterURL ? `<img data-cover-src="${escapeHTML(api(item.posterURL))}" alt="" loading="lazy">` : escapeHTML((item.title || "A").slice(0,1))}</button><div class="listening-copy"><h3><button type="button" data-action="open-detail" data-id="${escapeHTML(item.id)}">${escapeHTML(item.title)}</button></h3><p>${escapeHTML(item.author || item.narrator || "Audiobook")}</p><progress max="100" value="${percent}" aria-label="${Math.round(percent)} percent listened"></progress><span>${escapeHTML(left)}</span></div><button type="button" class="listening-resume" data-action="play-item" data-id="${escapeHTML(item.id)}" aria-label="Resume ${escapeHTML(item.title)}">Resume <span aria-hidden="true">▶</span></button></article>`;
    }
    const movieMetadataByID = new Map();
    const movieMetadataLoading = new Set();
    const movieMetadataErrors = new Map();
    let dismissedMovieIDs = new Set();

    async function loadMovieContinuePreferences() {
      try {
        const response = await fetch(api("/api/movies/continue"), { cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json();
        dismissedMovieIDs = new Set(data.dismissedMovieIDs || []);
        render();
      } catch (_) { /* Progress remains visible if preferences cannot load. */ }
    }

    async function setMovieDismissed(id, dismissed) {
      try {
        const response = await fetch(api(`/api/movies/${encodeURIComponent(id)}/continue`), {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ dismissed }),
        });
        if (!response.ok) throw new Error("Could not save this change. Try again.");
        const data = await response.json();
        dismissedMovieIDs = new Set(data.dismissedMovieIDs || []);
        render();
      } catch (error) { flashStatus(error.message); }
    }

    function rememberMovieStart(item) {
      if (dismissedMovieIDs.has(item.id)) void setMovieDismissed(item.id, false);
      if (progressFor(item.id)) return;
      // An old tab cannot know whether another device already started this
      // title, so confirm with the server before creating a zero-second
      // record. That keeps an interrupted start findable without ever
      // replacing real progress with a guess.
      refreshProgressFromServer(true).then(() => {
        if (progressFor(item.id)) return;
        if (nowPlayingItem?.id === item.id) {
          const media = npMedia();
          if (media && playbackPosition(media) > 1) return;
        }
        const record = { itemID: item.id, seconds: 0, duration: item.durationSeconds || 0,
                         updatedAt: nextProgressTimestamp(item.id), baseUpdatedAt: null };
        progressByID.set(item.id, record);
        savePendingProgress(record);
        writeProgressCheckpoint(record).then(async response => {
          if (response.status === 409) {
            adoptServerProgress(record, await response.json().catch(() => null));
            return;
          }
          if (response.ok) settleProgressCheckpoint(record, await response.json().catch(() => null));
        }).catch(() => {});
      }).catch(() => {});
    }

    function unfinishedMovies() {
      return items.filter(item => {
        if (item.kind !== "movie" || item.isPlaceholder) return false;
        const p = progressFor(item.id);
        const duration = Number(p?.duration) || Number(item.durationSeconds) || 0;
        return !!p && (duration <= 0 || Number(p.seconds) < Math.max(0, duration - 3));
      }).sort((a, b) => String(progressFor(b.id)?.updatedAt || "").localeCompare(String(progressFor(a.id)?.updatedAt || "")));
    }

    function movieContinueCard(item, dismissed = false) {
      const p = progressFor(item.id);
      const seconds = Math.max(0, Number(p?.seconds) || 0);
      const duration = Number(p?.duration) || Number(item.durationSeconds) || 0;
      const percent = duration > 0 ? Math.min(100, seconds / duration * 100) : 0;
      return `<article class="listening-card movie-continue-card"><button type="button" class="listening-art" data-action="open-detail" data-id="${escapeHTML(item.id)}" aria-label="Details for ${escapeHTML(item.title)}">${item.posterURL ? `<img data-cover-src="${escapeHTML(api(item.posterURL))}" alt="" loading="lazy">` : "▶"}</button><div class="listening-copy"><h3><button type="button" data-action="open-detail" data-id="${escapeHTML(item.id)}">${escapeHTML(item.title)}</button></h3><p>${seconds > 0 ? `Resume at ${escapeHTML(formatTime(seconds))}${duration > 0 ? ` · ${escapeHTML(formatTime(Math.max(0, duration - seconds)))} left` : ""}` : "Ready to continue"}</p><progress max="100" value="${percent}" aria-label="${Math.round(percent)} percent watched"></progress></div><div class="movie-continue-actions"><button type="button" class="listening-resume" data-action="play-item" data-id="${escapeHTML(item.id)}" aria-label="Resume ${escapeHTML(item.title)}">Resume ▶</button><button type="button" class="listening-resume" data-action="${dismissed ? "restore" : "dismiss"}-movie-continue" data-id="${escapeHTML(item.id)}" aria-label="${dismissed ? "Restore" : "Dismiss"} ${escapeHTML(item.title)}">${dismissed ? "Restore" : "Dismiss"}</button></div></article>`;
    }

    function movieContinueShelf() {
      const unfinished = unfinishedMovies();
      const continuing = unfinished.filter(item => !dismissedMovieIDs.has(item.id));
      const dismissed = unfinished.filter(item => dismissedMovieIDs.has(item.id));
      if (!unfinished.length) return "";
      return `<section class="web-rail movie-continue-shelf"><h2>Continue watching</h2><p class="sub">${continuing.length} unfinished · kept here until finished or dismissed</p><div class="movie-continue-grid">${continuing.map(item => movieContinueCard(item)).join("")}</div>${dismissed.length ? `<details class="movie-dismissed"><summary>Dismissed movies (${dismissed.length})</summary><div class="movie-continue-grid">${dismissed.map(item => movieContinueCard(item, true)).join("")}</div></details>` : ""}</section>`;
    }

    function movieShelfGroups(source) {
      const movies = (source || []).filter(item => item.kind === "movie" && !item.isPlaceholder);
      const byUpdated = (a, b) => (progressByID.get(b.id)?.updatedAt || "")
        .localeCompare(progressByID.get(a.id)?.updatedAt || "");
      const fresh = movies.filter(item => !isWatched(progressFor(item.id), item) && !inProgress(progressFor(item.id), item))
        .sort((a, b) => (b.year || 0) - (a.year || 0) || a.title.localeCompare(b.title));
      return {
        continueWatching: movies.filter(item => inProgress(progressFor(item.id), item)).sort(byUpdated),
        featured: fresh,
        quick: movies.filter(item => item.durationSeconds > 0 && item.durationSeconds < 2 * 60 * 60),
        long: movies.filter(item => item.durationSeconds >= 2 * 60 * 60),
        full: movies,
      };
    }

    function movieSpotlight(source) {
      const groups = movieShelfGroups(source);
      return groups.continueWatching[0] || groups.featured[0] || groups.full[0] || null;
    }

    function buildShowGroups(visibleIDs = null) {
      const map = new Map();
      const seen = new Set();
      for (const i of items) {
        if (i.kind !== "tvShow" || i.isPlaceholder || !(i.showGroupTitle || i.showTitle)) continue;
        if (visibleIDs && !visibleIDs.has(i.id)) continue;
        const key = itemGroupKey.get(i.id) ?? copyKey(i);
        if (seen.has(key)) continue;
        seen.add(key);
        const representative = copiesOf(i)[0];
        const groupID = i.showGroupID || i.showTitle;
        let show = map.get(groupID);
        if (!show) {
          show = { id:groupID, name:i.showGroupTitle || i.showTitle, searchText:"", seasons:new Map(), seasonArt:new Map(), posterItem:null, showPosterURL:null, curatedURL:null, artURL:null };
          map.set(groupID, show);
        }
        show.searchText += ` ${i.showTitle || ""} ${i.title || ""} ${i.subtitle || ""}`;
        const sn = i.seasonNumber ?? 0;
        if (!show.seasons.has(sn)) show.seasons.set(sn, []);
        show.seasons.get(sn).push(representative);
        if (i.posterURL && (!show.posterItem || !show.posterItem.posterURL)) show.posterItem = i;
        // Show cards use the show-folder art (or a curated poster), never a
        // season/extras poster that happens to sort first. Season cards use
        // the season-folder art with the same fallback chain.
        if (i.coverSource === "wikimedia-curated" && i.posterURL && !show.curatedURL) show.curatedURL = i.posterURL;
        if (i.showPosterURL && !show.showPosterURL) show.showPosterURL = i.showPosterURL;
        if (i.seasonPosterURL && !show.seasonArt.has(sn)) show.seasonArt.set(sn, i.seasonPosterURL);
      }
      for (const show of map.values()) {
        for (const eps of show.seasons.values())
          eps.sort((a,b)=>(a.episodeNumber??0)-(b.episodeNumber??0)||a.title.localeCompare(b.title));
        show.artURL = show.curatedURL || show.showPosterURL || show.posterItem?.posterURL || null;
        for (const [sn, eps] of show.seasons) {
          if (!show.seasonArt.has(sn) || !show.seasonArt.get(sn)) {
            const epArt = eps.map(e => e.seasonPosterURL || e.posterURL).find(Boolean);
            show.seasonArt.set(sn, epArt || show.artURL);
          }
        }
      }
      return Array.from(map.values()).sort((a,b)=>a.name.localeCompare(b.name));
    }

    function seasonLabel(n) {
      return n > 0 ? `Season ${String(n).padStart(2,"0")}` : "Specials / Extras";
    }

    // A card for a TV show folder: clicking drills in instead of opening the detail modal.
    function showCardHTML(show) {
      const epCount = Array.from(show.seasons.values()).reduce((n,e)=>n+e.length,0);
      let watchedCount = 0;
      for (const eps of show.seasons.values())
        for (const e of eps) if (isWatched(progressFor(e.id), e)) watchedCount++;
      const pct = epCount ? Math.round(watchedCount/epCount*100) : 0;
      const artURL = show.artURL || show.posterItem?.posterURL || null;
      const poster = artURL
        ? `<img class="poster" data-cover-src="${api(artURL)}" alt="" loading="lazy">`
        : "";
      const badge = pct >= 100
        ? `<span class="badge watched">WATCHED</span>`
        : (watchedCount > 0 ? `<span class="badge unwatched">${epCount-watchedCount} LEFT</span>` : "");
      return `
      <button class="card" data-show="${escapeHTML(show.id)}" data-action="open-show" aria-label="${escapeHTML(show.name)}">
        <div class="frame">${poster}<span class="play-glyph" aria-hidden="true">▶</span>${badge}</div>
        <h3>${escapeHTML(show.name)}</h3>
        <p class="meta">${show.seasons.size} season${show.seasons.size===1?"":"s"} • ${epCount} episode${epCount===1?"":"s"}</p>
      </button>`;
    }

    function episodeRowHTML(ep) {
      const p = progressFor(ep.id);
      const pct = (() => {
        if (!p || p.seconds <= 0) return 0;
        const dur = p.duration || ep.durationSeconds || 0;
        return dur > 0 ? Math.min(100, p.seconds/dur*100) : 0;
      })();
      const code = ep.seasonNumber != null && ep.episodeNumber != null
        ? `S${String(ep.seasonNumber).padStart(2,"0")}E${String(ep.episodeNumber).padStart(2,"0")}`
        : "—";
      return `
      <button class="ep-row" data-id="${ep.id}" data-action="open-detail" aria-label="${escapeHTML(code + " " + ep.title)}">
        <span class="code">${code}</span>
        <span class="eptitle">${escapeHTML(ep.title)}</span>
        <span class="runtime">${pct>0 ? (isWatched(p,ep) ? "Watched" : formatTime(p.seconds)+" / "+runtimeLabel(ep)) : runtimeLabel(ep)}</span>
        <span class="epbar"><i style="width:${pct}%"></i></span>
      </button>`;
    }

    function renderShowPage() {
      const groups = buildShowGroups();
      const show = groups.find(s => s.id === openShow) || groups.find(s => s.name === openShow);
      const grid = $("#grid");
      const pager = $("#pager");
      const seasons = $("#seasonList");
      $("#backRow").hidden = false;
      grid.className = "";
      pager.innerHTML = "";
      if (!show) {
        openShow = null;
        $("#backRow").hidden = true;
        seasons.innerHTML = "";
        render();
        return;
      }
      document.title = `${show.name} — TM Sonder`;
      const numbers = Array.from(show.seasons.keys()).sort((a,b)=>{
        if (a<=0 && b>0) return 1; if (b<=0 && a>0) return -1; return a-b;
      });
      grid.innerHTML = "";
      $("#continueRow").hidden = true;
      $("#backRow button").textContent = openSeason == null ? "‹ All Shows" : "‹ All Seasons";
      if (openSeason == null) {
        grid.className = "grid";
        seasons.innerHTML = "";
        grid.innerHTML = numbers.map(n => {
          const art = show.seasonArt.get(n) || show.artURL;
          const artHTML = art ? `<div class="frame"><img class="poster" data-cover-src="${api(art)}" alt="" loading="lazy"></div>` : "";
          return `<button class="card" data-action="open-season" data-season="${n}">
          ${artHTML}<h3>${seasonLabel(n)}</h3><p class="meta">${show.seasons.get(n).length} episodes</p></button>`;
        }).join("");
        return;
      }
      seasons.innerHTML = numbers.filter(n => n === openSeason).map(n => `
        <section class="season">
          <h2>${seasonLabel(n)} — ${show.seasons.get(n).length} episode${show.seasons.get(n).length===1?"":"s"}</h2>
          ${show.seasons.get(n).map(episodeRowHTML).join("")}
        </section>`).join("")
        || `<div class="empty-state">No episodes found.</div>`;
    }

    function openShowPage(name) {
      openShow = name;
      openSeason = null;
      currentPage = 1;
      setTab("tvshows", true);
      render();
      syncHash(true);
      window.scrollTo({ top:0 });
    }
    function leaveShow() {
      if (openSeason != null) {
        openSeason = null;
        render();
        syncHash(true);
        return;
      }
      openShow = null;
      document.title = "TM Sonder";
      $("#backRow").hidden = true;
      $("#seasonList").innerHTML = "";
      render();
      syncHash(false);
    }

    // --- URL state (#tab[/show/<name>|/page/<n>]) so refresh and Back work ---
    function syncHash(push) {
      const parts = [activeTab];
      if (["audiobooks", "books"].includes(activeTab)) {
        if (selectedListID) parts.push("list", selectedListID);
        else if (listsPageOpen) parts.push("lists");
      }
      if (selectedBookID) {
        parts.push("book", selectedBookID);
      } else if (openShow) {
        parts.push("show", openShow);
        if (openSeason != null) parts.push("season", String(openSeason));
      }
      else if (currentPage > 1) parts.push("page", String(currentPage));
      const h = "#" + parts.map(encodeURIComponent).join("/");
      if (location.hash === h) return;
      if (push) history.pushState(null, "", h);
      else history.replaceState(null, "", h);
    }
    function applyHash() {
      const seg = location.hash.replace(/^#\/?/, "").split("/")
        .filter(s => s !== "").map(decodeURIComponent);
      if (seg.length === 0) return false;
      const tabs = ["all", "movies", "tvshows", "documentaries", "audiobooks", "books", "storage", "optimize", "bookmarks"];
      // Keep old #lists links useful after Lists moved into the reading tabs.
      const legacyListsTab = tabIsHidden("books") && !tabIsHidden("audiobooks") ? "audiobooks" : "books";
      const requestedTab = seg[0] === "lists" ? legacyListsTab : seg[0];
      const tab = requestedTab === "bookmarks" ? requestedTab
        : tabs.includes(requestedTab) && !tabIsHidden(requestedTab) ? requestedTab : defaultLibraryTab();
      activeTab = tab;
      listsPageOpen = seg[0] === "lists" || (["audiobooks", "books"].includes(tab) && ["lists", "list"].includes(seg[1]));
      for (const b of document.querySelectorAll("#tabs button"))
        b.classList.toggle("active", b.dataset.tab === tab);
      openShow = null;
      openSeason = null;
      selectedListID = null;
      selectedBookID = null;
      bookPageReturnHash = "";
      currentPage = 1;
      let tail = 1;
      if (seg[1] === "list" && seg[2]) { selectedListID = seg[2]; tail = 3; }
      if (seg[0] === "lists" && seg[1] === "list" && seg[2]) { selectedListID = seg[2]; tail = 3; }
      if (seg[tail] === "book" && seg[tail + 1]) selectedBookID = seg[tail + 1];
      if (seg[1] === "show" && seg[2]) openShow = seg[2];
      if (openShow && seg[3] === "season" && /^\d+$/.test(seg[4] || "")) openSeason = Number(seg[4]);
      else if (seg[1] === "page") currentPage = Math.max(1, parseInt(seg[2], 10) || 1);
      if (tab !== requestedTab) syncHash(false);
      return true;
    }
    window.addEventListener("popstate", () => {
      applyHash();
      if (!openShow) {
        $("#backRow").hidden = true;
        $("#seasonList").innerHTML = "";
        if (!selectedBookID && document.title !== "TM Sonder") document.title = "TM Sonder";
      }
      renderFacets();
      render();
      if (activeTab === "optimize") {
        refreshOptimizationQueue();
        refreshAudiobookJobs();
      } else if (optimizationPollTimer) {
        clearTimeout(optimizationPollTimer);
        optimizationPollTimer = null;
      }
    });

    function setTab(tab, keepShow=false) {
      if (tab === "all" && !showAllLibraryTab) return;
      const previousTab = activeTab;
      activeTab = tab;
      document.body.classList.remove("mobile-filters-open");
      libraryShelfLimit = 96;
      if (tab !== previousTab) {
        selectedListID = null;
        listsPageOpen = false;
      }
      if (!keepShow) { openSeason = null; leaveShow(); }
      for (const b of document.querySelectorAll("#tabs button")) {
        b.classList.toggle("active", b.dataset.tab === tab);
      }
      if (tab !== "optimize" && optimizationPollTimer) {
        clearTimeout(optimizationPollTimer);
        optimizationPollTimer = null;
      }
    }

    function selectLibraryTab(tab) {
      if (tab === "all" && !showAllLibraryTab) return;
      selectedBookID = null;
      bookPageReturnHash = "";
      currentPage = 1;
      setTab(tab);
      // Facets are tab-scoped, so a selection from another tab is stale.
      selectedFacetValues.clear();
      facetQuery = "";
      chipsExpanded = false;
      genreCategory = null;
      const search = $("#facetSearch");
      if (search) search.value = "";
      renderFacets();
      render();
      if (tab === "optimize") {
        refreshOptimizationQueue();
        refreshAudiobookJobs();
      }
      syncHash(true);
      window.scrollTo({ top:0 });
    }

    function selectBookmarksPage() {
      activeTab = "bookmarks";
      selectedBookID = null;
      bookPageReturnHash = "";
      detailItemID = null;
      selectedListID = null;
      listsPageOpen = false;
      openShow = null;
      openSeason = null;
      currentPage = 1;
      document.title = "Bookmarks · TM Sonder";
      for (const button of document.querySelectorAll("#tabs button[data-tab]")) button.classList.remove("active");
      if (optimizationPollTimer) {
        clearTimeout(optimizationPollTimer);
        optimizationPollTimer = null;
      }
      render();
      syncHash(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }

    for (const b of document.querySelectorAll("#tabs button")) {
      b.addEventListener("click", () => selectLibraryTab(b.dataset.tab));
    }
    for (const button of document.querySelectorAll("[data-settings-tab]")) {
      button.addEventListener("click", () => {
        document.querySelector("#settingsDlg").close();
        if (button.dataset.settingsTab === "storage") {
          insightsKind = {movies:"movie",tvshows:"tvShow",documentaries:"documentary",audiobooks:"audiobook",books:"ebook"}[activeTab] || "";
          insightsLibraryID = ""; insightsData = null; insightsRequestGeneration++; insightsLoading = false;
        }
        selectLibraryTab(button.dataset.settingsTab);
      });
    }

    on("#bookAreaNav", "click", event => {
      const button = event.target.closest("[data-book-view]");
      if (!button || !["audiobooks", "books"].includes(activeTab)) return;
      const nextListsPage = button.dataset.bookView === "lists";
      if (listsPageOpen === nextListsPage && !selectedListID) return;
      listsPageOpen = nextListsPage;
      selectedListID = null;
      if (!listsPageOpen) renderFacets();
      render();
      syncHash(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    on("#audiobookFilterToggle", "click", () => { audiobookFiltersExpanded = !audiobookFiltersExpanded; render(); });

    async function refreshLists() {
      const response = await fetch(api("/api/lists"));
      if (!response.ok) throw new Error("Lists unavailable");
      lists = (await response.json()).lists || [];
      if (["all", "audiobooks", "books"].includes(activeTab)) renderLists();
      if (selectedBookID) renderBookDetailByID(selectedBookID);
    }

    async function refreshReadingState() {
      const response = await fetch(api("/api/reading"), { cache: "no-store" });
      if (!response.ok) throw new Error("Reading state unavailable");
      readingState = await response.json();
      readingState.queue = Array.isArray(readingState.queue) ? readingState.queue : [];
      readingState.records = Array.isArray(readingState.records) ? readingState.records : [];
      readingByID.clear();
      for (const record of readingState.records) readingByID.set(record.itemID, record);
      refreshBookmarkButtons();
      renderReadingLists();
      refreshProfileBookmarkCount();
      if (activeTab === "bookmarks") renderBookmarksPage();
      if (detailItemID && $("#detail")?.open) openDetail(detailItemID, true);
      if (selectedBookID) renderBookDetailByID(selectedBookID);
      await replayPendingReadingSessions();
    }

    async function setBookReadingFlag(itemID, field, value) {
      const response = await fetch(api("/api/reading/" + itemID), {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [field]: value }),
      });
      if (!response.ok) throw new Error("Could not update this book");
      const record = await response.json();
      readingByID.set(record.itemID, record);
      if (field === "queued") {
        const queue = readingState.queue.filter(id => id !== itemID);
        if (value) queue.push(itemID);
        readingState.queue = queue;
        refreshBookmarkButtons();
      }
      renderReadingLists();
      refreshProfileBookmarkCount();
      if (activeTab === "bookmarks") renderBookmarksPage();
      if (detailItemID && $("#detail")?.open) openDetail(detailItemID, true);
      if (selectedBookID) renderBookDetailByID(selectedBookID);
    }

    async function toggleCardBookmark(button) {
      const itemID = button.dataset.id;
      const queued = !readingState.queue.includes(itemID);
      button.disabled = true;
      button.setAttribute("aria-busy", "true");
      syncCardBookmark(button, queued);
      try {
        await setBookReadingFlag(itemID, "queued", queued);
      } catch (error) {
        refreshBookmarkButtons();
        showBookmarkToast(error.message || "Could not update this bookmark");
      } finally {
        button.disabled = false;
        button.removeAttribute("aria-busy");
      }
    }

    async function moveReadingQueue(index, direction) {
      const queue = [...readingState.queue];
      const target = index + direction;
      if (index < 0 || target < 0 || target >= queue.length) return;
      [queue[index], queue[target]] = [queue[target], queue[index]];
      const response = await fetch(api("/api/reading/queue/reorder"), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemIDs: queue }),
      });
      if (!response.ok) throw new Error("Could not reorder the reading queue");
      readingState.queue = (await response.json()).queue || queue;
      renderReadingLists();
      if (activeTab === "bookmarks") renderBookmarksPage();
    }

    async function shareBook(itemID) {
      const item = items.find(candidate => candidate.id === itemID);
      const canonicalID = readingRecordID(item) || itemID;
      const shareURL = new URL("/", window.location.href);
      shareURL.search = "";
      shareURL.hash = "";
      shareURL.searchParams.set("book", canonicalID);
      const data = { title: item?.title || "TM Sonder book", text: item?.author ? `By ${item.author}` : "Open this book in TM Sonder", url: shareURL.toString() };
      const status = $("#bookDetailShareStatus") || $("#detailShareStatus");
      try {
        if (navigator.share) {
          if (status) status.textContent = "Opening share sheet…";
          await navigator.share(data);
        } else if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(data.url);
        else throw new Error("Sharing is unavailable in this browser");
        if (status) status.textContent = navigator.share ? "Book shared." : "Book link copied.";
      } catch (error) {
        if (status) status.textContent = error?.name === "AbortError" ? "" : (error.message || "Could not share this book");
      }
    }

    function renderReadingQueue() {
      if (!["all", "audiobooks", "books"].includes(activeTab)) return "";
      const entries = readingState.queue.map((id, index) => ({
        id, index, item: items.find(candidate => candidate.id === id),
      })).filter(entry => entry.item && ["audiobook", "ebook"].includes(entry.item.kind));
      const rows = entries.map(({ id, index, item }) => {
        const poster = item.posterURL
          ? `<img class="queue-cover" data-cover-src="${escapeHTML(api(item.posterURL))}" alt="" loading="lazy">`
          : `<span class="queue-cover queue-cover-empty" aria-hidden="true">▧</span>`;
        const progress = item.kind === "audiobook" ? progressForItem(item) : null;
        const progressLabel = progress?.seconds > 0
          ? ` · ${formatProgressPercent(progress.seconds / (progress.duration || item.durationSeconds || 1) * 100)}% heard`
          : "";
        return `<li>${poster}<span class="queue-position">${index + 1}.</span><button class="queue-title" data-action="open-detail" data-id="${escapeHTML(id)}">${escapeHTML(item.title)}</button><span class="queue-meta">${escapeHTML([item.author, kindLabel(item.kind)].filter(Boolean).join(" · ") + progressLabel)}</span><span class="queue-actions"><button type="button" data-action="move-reading-queue" data-index="${index}" data-direction="-1" aria-label="Move ${escapeHTML(item.title)} up" ${index === 0 ? "disabled" : ""}>↑</button><button type="button" data-action="move-reading-queue" data-index="${index}" data-direction="1" aria-label="Move ${escapeHTML(item.title)} down" ${index === readingState.queue.length - 1 ? "disabled" : ""}>↓</button><button type="button" data-action="remove-reading-queue" data-id="${escapeHTML(id)}">Remove</button></span></li>`;
      }).join("");
      return `<section class="reading-queue"><div class="reading-queue-head"><div><h3>Bookmarks · reading queue</h3><p>Saved books also appear in Profile → Bookmarks, oldest first by default.</p></div><span>${entries.length}</span></div><p class="queue-status" id="readingQueueStatus" role="status" aria-live="polite"></p>${rows ? `<ol>${rows}</ol>` : `<p class="queue-empty">Your queue is empty. Bookmark a book from its details to keep it here.</p>`}</section>`;
    }

    function bookmarkEntries() {
      return readingState.queue.map((id, index) => {
        const item = items.find(candidate => candidate.id === id);
        const record = readingByID.get(id);
        return { id, index, item, record, queuedAt: record?.queuedAt || "" };
      }).filter(entry => entry.item && ["audiobook", "ebook"].includes(entry.item.kind));
    }

    function refreshProfileBookmarkCount() {
      const count = bookmarkEntries().length;
      const badge = $("#profileBookmarkCount");
      const button = $("#profileBookmarksBtn");
      if (badge) badge.textContent = String(count);
      if (button) button.setAttribute("aria-label", `Bookmarks, ${count} ${count === 1 ? "book" : "books"}`);
    }

    function renderBookmarksPage() {
      const host = $("#bookmarksView");
      if (!host) return;
      const entries = sortBookmarkEntries(bookmarkEntries(), bookmarksSort);
      host.innerHTML = entries.length ? entries.map((entry, position) => {
        const { id, index, item, record } = entry;
        const poster = item.posterURL
          ? `<img class="queue-cover" data-cover-src="${escapeHTML(api(item.posterURL))}" alt="" loading="lazy">`
          : `<span class="queue-cover queue-cover-empty" aria-hidden="true">▧</span>`;
        const progress = item.kind === "audiobook" ? progressForItem(item) : null;
        const progressLabel = progress?.seconds > 0
          ? ` · ${formatProgressPercent(progress.seconds / (progress.duration || item.durationSeconds || 1) * 100)}% heard`
          : "";
        const author = item.author ? `${item.author} · ` : "";
        const addedAt = record?.queuedAt
          ? `Added ${new Date(record.queuedAt).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}`
          : `Queue position ${index + 1}`;
        const reorder = bookmarksSort === "manual"
          ? `<button type="button" data-action="move-reading-queue" data-index="${index}" data-direction="-1" aria-label="Move ${escapeHTML(item.title)} up" ${index === 0 ? "disabled" : ""}>↑</button><button type="button" data-action="move-reading-queue" data-index="${index}" data-direction="1" aria-label="Move ${escapeHTML(item.title)} down" ${index === readingState.queue.length - 1 ? "disabled" : ""}>↓</button>`
          : "";
        return `<li>${poster}<span class="queue-position">${position + 1}.</span><button class="queue-title" data-action="open-detail" data-id="${escapeHTML(id)}">${escapeHTML(item.title)}</button><span class="queue-meta">${escapeHTML(`${author}${kindLabel(item.kind)}${progressLabel}`)}</span><time class="bookmark-added-at"${record?.queuedAt ? ` datetime="${escapeHTML(record.queuedAt)}"` : ""}>${escapeHTML(addedAt)}</time><span class="queue-actions">${reorder}<button type="button" data-action="remove-reading-queue" data-id="${escapeHTML(id)}">Remove</button></span></li>`;
      }).join("") : `<li class="bookmarks-empty">No bookmarks yet. Open an audiobook or ebook and choose “Bookmark for later” to start your queue.</li>`;
      refreshProfileBookmarkCount();
    }

    function renderLikedBooks() {
      if (!["all", "audiobooks", "books"].includes(activeTab)) return "";
      const liked = [...readingByID.values()]
        .filter(record => record.likedAt)
        .map(record => ({ record, item: items.find(candidate => candidate.id === record.itemID) }))
        .filter(entry => entry.item && ["audiobook", "ebook"].includes(entry.item.kind))
        .sort((a, b) => a.item.title.localeCompare(b.item.title));
      if (!liked.length) return "";
      return `<section class="liked-books"><div class="reading-queue-head"><div><h3>Liked books</h3><p>Your saved favourites across audiobooks and ebooks.</p></div><span>${liked.length}</span></div><div class="liked-book-grid">${liked.slice(0, 48).map(({ record, item }) => {
        const cover = item.posterURL ? `<img data-cover-src="${escapeHTML(api(item.posterURL))}" alt="" loading="lazy">` : `<span aria-hidden="true">♥</span>`;
        return `<article class="liked-book">${cover}<button class="queue-title" data-action="open-detail" data-id="${escapeHTML(item.id)}">${escapeHTML(item.title)}</button><button type="button" data-action="toggle-book-like" data-id="${escapeHTML(record.itemID)}" aria-label="Unlike ${escapeHTML(item.title)}">♥</button></article>`;
      }).join("")}</div></section>`;
    }

    async function listMutation(path, options) {
      const response = await fetch(api(path), options);
      if (!response.ok) throw new Error((await response.text()) || "List update failed");
      await refreshLists();
    }

    // Media managers name files "Title (Year)", and the scanner keeps that
    // suffix as the title. Matching a curated "Title (Year)" entry against a
    // catalog "Title (Year)" therefore has to drop the suffix from the
    // candidate side first, or every movie match falls through to the loose
    // containment path below and the year check stops meaning anything.
    function listRecordParts(rawTitle, rawYear) {
      const title = String(rawTitle || "");
      const match = CURATED_TITLE_YEAR.exec(title);
      return {
        title: match ? match[1].trim() : title,
        year: Number(rawYear) || (match ? Number(match[2]) : 0),
      };
    }

    // Containment is a last resort, so it needs enough shared text to mean
    // something. Without a floor, a one-letter entry like "M" matches any
    // title containing an "m" — which is how a bonus-feature extra ends up on
    // a greatest-films shelf.
    const LOOSE_MATCH_MIN = 5;
    function looseTitleMatch(wanted, key) {
      return Math.min(wanted.length, key.length) >= LOOSE_MATCH_MIN &&
        (key.includes(wanted) || wanted.includes(key));
    }

    // Every media kind in a curated list needs its own candidate pool, because
    // a shelf for movies must never match a documentary with the same title.
    // The pool key is the sorted kind list, and TV pools are built from show
    // groups rather than episodes so a list entry names a series, not S01E01.
    function listCandidateIndex(kinds = CURATED_KINDS.book) {
      const wanted = [...kinds].sort();
      const signature = wanted.join(",");
      const cached = listCandidateState.get(signature);
      if (cached && cached.items === items && cached.generation === listIndexGeneration) return cached;

      const records = [];
      if (wanted.includes("tvShow")) {
        for (const show of buildShowGroups()) {
          const item = show.posterItem || [...show.seasons.values()].flat()[0];
          if (!item) continue;
          const parts = listRecordParts(show.name, 0);
          records.push({ item, show, ...parts, key: listTitleKey(parts.title) });
        }
      }
      for (const kind of wanted) {
        if (kind === "tvShow") continue;
        for (const item of items) {
          if (item.kind !== kind || item.isPlaceholder) continue;
          const parts = listRecordParts(item.title, item.year);
          records.push({ item, show: null, ...parts, key: listTitleKey(parts.title) });
        }
      }
      records.sort((a, b) => String(a.title || "").localeCompare(String(b.title || "")));

      // Exact-title buckets hold one record per year so a year-aware lookup
      // resolves a remake without scanning, and a title-only lookup still finds
      // something when the catalog has the film under an unrecorded year.
      const exact = new Map();
      for (const record of records) {
        if (!record.key) continue;
        if (!exact.has(record.key)) exact.set(record.key, { any: null, byYear: new Map() });
        const bucket = exact.get(record.key);
        if (record.year) {
          if (!bucket.byYear.has(record.year)) bucket.byYear.set(record.year, record);
          else if (!bucket.any) bucket.any = record;
        } else if (!bucket.any) {
          bucket.any = record;
        }
      }
      const candidates = records.map(record => record.item);
      const state = {
        items, generation: listIndexGeneration, signature, candidates, records, exact, matches: new Map(),
      };
      listCandidateState.set(signature, state);
      return state;
    }

    // listCandidates keeps its historical meaning: the pool of items the current
    // tab's lists may add. An unfiltered tab (home) offers every kind.
    function listCandidates(kinds = tabCatalogKinds()) {
      return listCandidateIndex(kinds.length ? kinds : allListKinds()).candidates;
    }

    function allListKinds() {
      return Object.values(CURATED_KINDS).flat();
    }

    // A curated entry resolves to a candidate record. `entry` is either a parsed
    // {title, year} or a bare title string from a hand-written list.
    function candidateForEntry(entry, kinds) {
      const parsed = typeof entry === "string" ? parseCuratedEntry(entry) : entry;
      if (!parsed?.title) return null;
      const state = listCandidateIndex(kinds);
      const wanted = listTitleKey(parsed.title);
      const cacheKey = wanted + "|" + (parsed.year || 0);
      if (state.matches.has(cacheKey)) return state.matches.get(cacheKey) || null;

      let match = null;
      const bucket = state.exact.get(wanted);
      if (bucket) {
        if (parsed.year) {
          // Prefer the same year, then a catalog entry with no year at all.
          // A different known year is a different film, not a near miss.
          match = bucket.byYear.get(parsed.year) || (bucket.any && !bucket.any.year ? bucket.any : null);
        } else {
          match = bucket.any || [...bucket.byYear.values()][0] || null;
        }
      }
      if (!match && wanted) {
        const loose = state.records.find(record =>
          looseTitleMatch(wanted, record.key) &&
          (!parsed.year || !record.year || record.year === parsed.year));
        match = loose || null;
      }
      state.matches.set(cacheKey, match || false);
      return match;
    }

    // Kept for the reading-list UI, which still speaks in bare titles.
    function candidateForListTitle(title, candidates, kinds) {
      const state = listCandidateIndex(kinds);
      const pool = candidates || state.candidates;
      if (pool !== state.candidates) {
        const wanted = listTitleKey(title);
        return pool.find(item => {
          const actual = listTitleKey(item.title);
          return actual === wanted || actual.includes(wanted) || wanted.includes(actual);
        });
      }
      return candidateForEntry(parseCuratedEntry(title), kinds)?.item || null;
    }

    function updateListBookChoices(input) {
      const card = input.closest("[data-list-id]");
      const select = card?.querySelector("[data-list-select]");
      if (!select) return;
      const wanted = listTitleKey(input.value);
      if (!wanted) {
        select.innerHTML = '<option value="">Type to search for a title…</option>';
        select.disabled = true;
        return;
      }
      const matches = listCandidateIndex(listPoolKinds()).records
        .filter(record => record.key.includes(wanted))
        .slice(0, 80)
        .map(record => record.item);
      select.innerHTML = matches.length
        ? `<option value="">Choose a matching title…</option>${matches.map(item => `<option value="${escapeHTML(item.id)}">${escapeHTML(item.title || item.id)}</option>`).join("")}`
        : '<option value="">No matching titles</option>';
      select.disabled = matches.length === 0;
    }

    // The kinds the add-row and the shelf picker should offer right now. A list
    // can hold any kind, so an existing list keeps the pool of whatever catalog
    // it was opened from; the home tab offers everything.
    function listPoolKinds() {
      const kinds = tabCatalogKinds();
      return kinds.length ? kinds : allListKinds();
    }

    // ── Curated shelves as discovery rails ─────────────────────────────────
    // The curated data used to be an admin surface: you could save a shelf but
    // never browse one. A shelf earns a rail once the library already holds
    // enough of it to be worth looking at — that is the interesting case,
    // because the titles still missing become an obvious shopping list. The
    // rail keeps the list's own ranking, which is the whole point of a canon:
    // the top of a "greatest films" shelf is not its first letter.
    //
    // Many book shelves are the same 100 titles under different publications'
    // names. They collapse to one rail, because three identically-worded
    // "67 of 100 owned" shelves is noise rather than choice.
    const CURATED_RAIL_MIN = 4;
    const CURATED_RAIL_MAX = 2;

    function curatedShelves(kinds, limit = CURATED_RAIL_MAX) {
      const shelves = curatedListsForKinds(kinds)
        .map(list => {
          const records = list.entries.map(entry => candidateForEntry(entry, kinds)).filter(Boolean);
          return { list, records, missing: list.entries.length - records.length };
        })
        .filter(shelf => shelf.records.length >= CURATED_RAIL_MIN);
      // Most covered first, then by name so a shelf cannot reorder between
      // renders just because two lists tie on coverage.
      shelves.sort((a, b) => b.records.length - a.records.length || a.list.name.localeCompare(b.list.name));
      const seen = new Set();
      return shelves.filter(shelf => {
        if (seen.has(shelf.list.signature)) return false;
        seen.add(shelf.list.signature);
        return true;
      }).slice(0, limit);
    }

    function curatedShelfSub(shelf) {
      const owned = shelf.records.length;
      const total = shelf.list.entries.length;
      return shelf.missing
        ? `${owned} of ${total} owned · ${shelf.missing} still to find`
        : `all ${total} of this shelf is in your library`;
    }

    function curatedShelfControl(shelf) {
      const saved = !!savedListForRecommendation(shelf.list);
      return `<button type="button" class="rail-browse" data-action="use-recommended-list" data-recommended-id="${escapeHTML(shelf.list.id)}" ${listFollowInProgress ? "disabled" : ""}>${saved ? "Followed · open" : "Follow list"}</button>`;
    }

    function curatedShelfCards(shelf, limit = 18) {
      return shelf.records
        .slice(0, limit)
        .map(record => (record.show ? showCardHTML(record.show) : cardHTML(record.item)));
    }

    // The curated shelf picker only offers lists that can match the tab's own
    // catalog, so the Movies tab never proposes a book shelf and a film's
    // coverage count is measured against movies alone.
    function curatedListsForTab() {
      const kinds = tabCatalogKinds();
      const candidates = kinds.length ? curatedListsForKinds(kinds) : CURATED_LISTS;
      const seen = new Set();
      return candidates.filter(list => {
        if (seen.has(list.signature)) return false;
        seen.add(list.signature);
        return true;
      });
    }

    function renderLists() {
      const host = $("#listsView");
      if (!host) return;
      const title = $("#listsTitle");
      if (title) title.textContent = listsPageOpen
        ? activeTab === "audiobooks" ? "Audiobook lists" : "Ebook lists"
        : "Lists and curated shelves";
      const intro = $("#listsIntro");
      if (intro) intro.textContent = listsPageOpen
        ? "Mark a list as a series reading order, add the books, and use the arrows to arrange them. Each book page will show what comes before and after; other lists stay independent."
        : "A title can appear in many lists. Mark a list as a series reading order to use it for Previous/Next book navigation. Curated shelves below match the catalog you are browsing.";
      const kinds = listPoolKinds();
      const candidates = listCandidates(kinds);
      const poolLabel = listPoolLabel(kinds);
      const curated = curatedListsForTab();
      const selectedList = selectedListID ? lists.find(list => list.id === selectedListID) : null;
      const recommended = selectedList ? "" : `<section class="recommended-lists"><div class="recommended-lists-head"><div><h3>Lists to follow for ${escapeHTML(poolLabel)}</h3><p class="muted">Following saves an ordered queue in Sonder. Owned titles are added; missing ones stay visible as a checklist. These curated lists are built in, not live publisher feeds.</p></div><span class="muted">${curated.length} lists</span></div><div class="recommended-list-grid">${curated.map(list => {
        const present = list.entries.filter(entry => candidateForEntry(entry, kinds)).length;
        const missing = list.entries.length - present;
        const alreadyAdded = !!savedListForRecommendation(list);
        return `<button class="recommended-list-card" data-action="use-recommended-list" data-recommended-id="${escapeHTML(list.id)}" ${listFollowInProgress ? "disabled" : ""}><span class="recommended-list-icon">▦</span><strong>${escapeHTML(list.name)}</strong><span class="muted">${escapeHTML(list.description)}</span><span class="recommended-list-meta">${present} owned · ${missing} to find · ${alreadyAdded ? "Followed · open" : "Follow list"}</span></button>`;
      }).join("")}</div></section>`;
      const savedLists = selectedList ? [selectedList] : lists;
      const saved = savedLists.map(list => {
        const entries = (list.items || []).map((entry, index) => {
          const item = entry.item || {};
          const cover = item.posterURL ? `<img class="list-entry-cover" data-cover-src="${escapeHTML(api(item.posterURL))}" alt="" loading="lazy">` : `<span class="list-entry-cover list-entry-cover-empty" aria-hidden="true">▧</span>`;
          const bookmark = listEntryBookmarkHTML(item);
          const tags = (entry.tags || []).map(tag => `<span class="tag">${escapeHTML(tag)}</span>`).join("");
          return `<li><span class="list-entry-art">${cover}${bookmark}</span><span class="list-position">${index + 1}.</span><button class="list-entry-title" data-action="open-detail" data-id="${escapeHTML(item.id || "")}">${escapeHTML(item.title || item.id || "Unknown title")}</button><span class="list-entry-tags">${tags}</span><span class="list-entry-actions"><button data-action="move-list-item" data-list-id="${escapeHTML(list.id)}" data-index="${index}" data-direction="up" ${index === 0 ? "disabled" : ""}>↑</button><button data-action="move-list-item" data-list-id="${escapeHTML(list.id)}" data-index="${index}" data-direction="down" ${index === list.items.length - 1 ? "disabled" : ""}>↓</button><button data-action="remove-list-item" data-list-id="${escapeHTML(list.id)}" data-item-id="${escapeHTML(item.id || "")}">Remove</button></span></li>`;
        }).join("");
        const addRow = selectedList
          ? `<div class="list-add-row"><input class="list-book-search" data-list-book-search placeholder="Search ${escapeHTML(poolLabel.toLowerCase())} to add…" aria-label="Search titles to add"><select data-list-select aria-label="Title to add" disabled><option value="">Type to search for a title…</option></select><input data-list-tags placeholder="Entry tags, comma separated" aria-label="Entry tags"><button class="primary" data-action="add-list-item" data-list-id="${escapeHTML(list.id)}">Add</button></div>`
          : "";
        const listTags = (list.tags || []).filter(tag => tag !== "sonder-top-100").map(tag => `<span class="tag">${escapeHTML(tag)}</span>`).join("");
        const seriesList = isSeriesList(list);
        const seriesToggle = `<button type="button" class="list-series-toggle" data-action="toggle-series-list" data-list-id="${escapeHTML(list.id)}" aria-pressed="${seriesList}">${seriesList ? "✓ Series order on" : "Use as series order"}</button>`;
        const recommendation = recommendationForSavedList(list);
        const recommendationKinds = recommendation ? curatedKindsInPool(recommendation, kinds) : [];
        const missing = recommendation ? recommendation.entries.filter(entry => !candidateForEntry(entry, recommendationKinds)) : [];
        const missingHTML = missing.length ? `<section class="list-missing"><div><strong>${missing.length} missing titles</strong><p class="muted">Not currently anywhere in your ${escapeHTML(listPoolLabel(recommendationKinds).toLowerCase())}.</p></div><button data-action="export-missing" data-list-id="${escapeHTML(list.id)}">Export missing .txt</button><ol>${missing.map(entry => `<li>${escapeHTML(entry.year ? `${entry.title} (${entry.year})` : entry.title)}</li>`).join("")}</ol></section>` : "";
        const title = selectedList
          ? `<h3>${escapeHTML(list.name)}</h3>`
          : `<h3><button class="list-open-title" data-action="open-reading-list" data-list-id="${escapeHTML(list.id)}">${escapeHTML(list.name)}</button></h3>`;
        return `<article class="reading-list${selectedListID === list.id ? " selected-reading-list" : ""}" data-list-id="${escapeHTML(list.id)}"><div class="reading-list-head"><div>${title}${list.description ? `<p>${escapeHTML(list.description)}</p>` : ""}<div>${listTags}</div></div><div class="list-header-actions">${seriesToggle}<button data-action="delete-list" data-list-id="${escapeHTML(list.id)}">Delete</button></div></div>${addRow}<ol>${entries || '<li class="list-empty">No titles yet.</li>'}</ol>${missingHTML}</article>`;
      }).join("");
      const detailHeader = selectedList ? `<div class="list-detail-header"><button data-action="back-to-lists">‹ All lists</button><span class="muted">Dedicated list page</span></div>` : "";
      host.innerHTML = detailHeader + renderReadingQueue() + renderLikedBooks() + recommended + (saved || '<div class="empty-state">Create a list to start building a queue.</div>');
    }

    function listPoolLabel(kinds) {
      const names = (kinds || []).map(kindLabel);
      if (!names.length) return "this catalog";
      // The home tab pools every kind; naming all five would be noise.
      if (names.length > 2) return "your whole library";
      if (names.length === 1) return names[0];
      return names[0] + " and " + names[1];
    }

    function exportMissingList(listID) {
      const list = lists.find(candidate => candidate.id === listID);
      const recommendation = recommendationForSavedList(list);
      if (!recommendation) return;
      const kinds = curatedKindsInPool(recommendation);
      const missing = recommendation.entries.filter(entry => !candidateForEntry(entry, kinds));
      const label = (entry) => (entry.year ? `${entry.title} (${entry.year})` : entry.title);
      const body = [`${recommendation.name} — missing titles`, "", ...missing.map((entry, index) => `${index + 1}. ${label(entry)}`), ""].join("\n");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([body], { type: "text/plain;charset=utf-8" }));
      link.download = `${recommendation.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-missing.txt`;
      link.click();
      URL.revokeObjectURL(link.href);
    }

    // Materializing a curated shelf keeps the list's own ranking, so a saved
    // shelf is a queue rather than an alphabetical dump.
    async function useRecommendedList(recommendedID) {
      if (listFollowInProgress) return;
      const recommendation = CURATED_LISTS.find(list => list.id === recommendedID);
      if (!recommendation) return;
      const existing = savedListForRecommendation(recommendation);
      if (existing) {
        setListActionStatus("");
        listsPageOpen = ["audiobooks", "books"].includes(activeTab);
        selectedListID = existing.id;
        syncHash(true);
        render();
        return;
      }
      let added = 0;
      let totalOwned = 0;
      try {
        listFollowInProgress = true;
        const kinds = curatedKindsInPool(recommendation);
        const owned = recommendation.entries.map(entry => candidateForEntry(entry, kinds)).filter(Boolean);
        totalOwned = owned.length;
        setListActionStatus(`Following “${recommendation.name}”… adding ${totalOwned} books from your library.`);
        document.querySelectorAll('[data-action="use-recommended-list"]').forEach(button => { button.disabled = true; });
        const tags = ["recommended", "curated"];
        if (recommendation.entries.length === 100) tags.push("sonder-top-100");
        const created = await fetch(api("/api/lists"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: recommendation.name, description: recommendation.description, tags }) });
        if (!created.ok) throw new Error((await created.text()) || "Could not create recommendation list");
        const list = await created.json();
        for (const [position, record] of owned.entries()) {
          const response = await fetch(api(`/api/lists/${encodeURIComponent(list.id)}/items`), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemID: record.item.id, position, tags: ["recommended"] }) });
          if (!response.ok) throw new Error((await response.text()) || `Could not add ${record.item.title || "a book"} to the list`);
          added++;
          setListActionStatus(`Following “${recommendation.name}”… added ${added} of ${totalOwned} owned books.`);
        }
        listsPageOpen = ["audiobooks", "books"].includes(activeTab);
        selectedListID = list.id;
        syncHash(true);
        await refreshLists();
        setListActionStatus(`Following complete: ${added} titles added in order; ${recommendation.entries.length - added} still to find.`);
        render();
      } catch (error) {
        setListActionStatus(added
          ? `List follow stopped after ${added} of ${totalOwned} owned titles. You can retry after checking the partial list.`
          : "Could not follow this list. Please try again.");
        alert(error.message || "Could not add recommendation list");
      } finally {
        listFollowInProgress = false;
        document.querySelectorAll('[data-action="use-recommended-list"]').forEach(button => { button.disabled = false; });
      }
    }

    on("#listCreateForm", "submit", async e => {
      e.preventDefault();
      const tags = $("#newListTags").value.split(",").map(value => value.trim()).filter(Boolean);
      if ($("#newListSeries")?.checked && !isSeriesList({ tags })) tags.push("series");
      try {
        await listMutation("/api/lists", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: $("#newListName").value, description: $("#newListDescription").value, tags }) });
        e.target.reset();
      } catch (error) { alert(error.message || "Could not create list"); }
    });

    function movieMetaInitials(name) {
      return String(name || "?")
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map(part => part[0])
        .join("")
        .toUpperCase() || "?";
    }

    function movieMetadataMarkup(item) {
      const metadata = movieMetadataByID.get(item.id);
      if (movieMetadataLoading.has(item.id)) {
        return `<section class="movie-meta-loading" aria-live="polite"><span class="catalog-kicker">LOOKING CLOSER</span><p>Loading cast, characters, and ratings…</p></section>`;
      }
      if (movieMetadataErrors.has(item.id)) {
        return `<section class="movie-meta-loading movie-meta-error"><span class="catalog-kicker">LOCAL METADATA</span><p>Online cast and rating details are unavailable right now. Your movie is still ready to play.</p><button type="button" data-action="retry-movie-metadata" data-id="${escapeHTML(item.id)}">Try again</button></section>`;
      }
      if (!metadata) return "";

      const directors = (metadata.directors || []).filter(Boolean);
      const genres = (metadata.genres || []).filter(Boolean).slice(0, 8);
      const ratings = (metadata.ratings || []).filter(rating => rating && rating.value);
      const cast = (metadata.cast || []).filter(member => member && member.name).slice(0, 10);
      const creditBits = [];
      if (directors.length) creditBits.push(`<span><strong>Directed by</strong>${escapeHTML(directors.join(", "))}</span>`);
      if (genres.length) creditBits.push(`<span><strong>Genres</strong>${genres.map(genre => escapeHTML(genre)).join(" · ")}</span>`);
      const creditsHTML = creditBits.length ? `<div class="movie-credits">${creditBits.join("")}</div>` : "";
      const ratingsHTML = ratings.length ? `
        <section class="movie-ratings" aria-label="Movie ratings">
          <div class="movie-section-head"><h3>Ratings</h3><span>Published snapshots</span></div>
          <div class="movie-rating-grid">${ratings.map(rating => `
            <div class="movie-rating"><strong>${escapeHTML(rating.value)}</strong><span>${escapeHTML(rating.source || "Wikidata")}</span>${rating.method ? `<small>${escapeHTML(rating.method)}</small>` : ""}</div>`).join("")}</div>
        </section>` : "";
      const castHTML = cast.length ? `
        <section class="movie-cast" aria-label="Main cast">
          <div class="movie-section-head"><h3>Cast &amp; characters</h3><span>${cast.length} cast members</span></div>
          <div class="movie-cast-grid">${cast.map(member => `
            <div class="movie-cast-member">
              <div class="movie-cast-portrait"><span aria-hidden="true">${escapeHTML(movieMetaInitials(member.name))}</span>${member.imageURL ? `<img data-movie-portrait src="${escapeHTML(member.imageURL)}" alt="" loading="lazy">` : ""}</div>
              <strong>${escapeHTML(member.name)}</strong>
              ${member.character ? `<span>${escapeHTML(member.character)}</span>` : ""}
            </div>`).join("")}</div>
        </section>` : `<p class="movie-meta-muted">No cast details are indexed for this title yet.</p>`;
      const sourceHTML = metadata.wikiURL ? `<a class="movie-meta-source" href="${escapeHTML(metadata.wikiURL)}" target="_blank" rel="noopener">Metadata source: Wikipedia / Wikidata ↗</a>` : "";
      return `${creditsHTML}${ratingsHTML}${castHTML}${sourceHTML}`;
    }

    // Keep an expanded file section open when enrichment finishes or is retried.
    function refreshMovieDetail(item) {
      const targets = [];
      if (selectedMovieID === item.id && !$("#movieCatalog")?.hidden) targets.push($("#movieDetailBody"));
      if (detailItemID === item.id && $("#detail").open) targets.push($("#detailBody"));
      for (const target of targets) {
        const expanded = !!target.querySelector(".movie-file-details")?.open;
        const scrollTop = target.scrollTop;
        target.innerHTML = movieDetailMarkup(item);
        const files = target.querySelector(".movie-file-details");
        if (files) files.open = expanded;
        target.scrollTop = scrollTop;
      }
    }

    document.addEventListener("error", event => {
      if (event.target.matches?.("img[data-movie-portrait]")) event.target.hidden = true;
    }, true);

    function requestMovieMetadata(item) {
      if (!item || movieMetadataByID.has(item.id) || movieMetadataLoading.has(item.id) || movieMetadataErrors.has(item.id)) return;
      movieMetadataLoading.add(item.id);
      fetch(api(`/api/movies/${encodeURIComponent(item.id)}/metadata`), { cache: "no-store" })
        .then(async response => {
          if (!response.ok) throw new Error(`metadata ${response.status}`);
          return response.json();
        })
        .then(metadata => movieMetadataByID.set(item.id, metadata || {}))
        .catch(error => {
          console.warn("Movie metadata unavailable", error);
          movieMetadataErrors.set(item.id, true);
        })
        .finally(() => {
          movieMetadataLoading.delete(item.id);
          refreshMovieDetail(item);
        });
    }

    function movieDetailMarkup(item) {
      const p = progressFor(item.id);
      const plan = playbackPlan(item);
      const resumeAt = p && p.seconds > 5 ? p.seconds : 0;
      const isCurrent = nowPlayingItem && nowPlayingItem.id === item.id;
      const media = npMedia();
      const metadata = movieMetadataByID.get(item.id);
      const playingNow = isCurrent && media && !media.paused;
      const playLabel = playingNow ? "Pause" : resumeAt ? `Resume at ${formatTime(resumeAt)}` : "Play movie";
      const title = item.title || "Untitled movie";
      const poster = item.posterURL
        ? `<img src="${escapeHTML(api(item.posterURL))}" alt="" fetchpriority="high" decoding="async">`
        : escapeHTML(title.slice(0, 1).toUpperCase() || "M");
      const meta = [item.year || "", runtimeLabel(item), item.probedHeight ? `${item.probedWidth || "?"}×${item.probedHeight}` : ""]
        .filter(Boolean).join(" · ");
      const tags = (item.tags || []).slice(0, 8)
        .map(tag => `<span class="tag">${escapeHTML(tag)}</span>`).join("");
      const synopsis = metadata?.primer || item.summary || "";
      const percent = item.durationSeconds > 0 && p ? Math.max(0, Math.min(100, p.seconds / item.durationSeconds * 100)) : 0;
      const progress = p && p.seconds > 5
        ? `<div class="movie-watch-progress"><span>${isWatched(p, item) ? "Watched" : `Continue from ${formatTime(p.seconds)}`}</span>${item.durationSeconds > 0 ? `<progress max="100" value="${percent}" aria-label="${Math.round(percent)} percent watched"></progress>` : ""}</div>` : "";
      const facts = [
        ["Container", String(item.format || "").toUpperCase()],
        ["Resolution", item.probedHeight ? `${item.probedWidth || "?"} × ${item.probedHeight}` : ""],
        ["Video codec", item.probedCodec],
        ["Audio", (item.embeddedAudioTracks || []).map(track => track.label || track.languageCode).filter(Boolean).join(" · ") || (item.probedAudioCodecs || []).join(" · ")],
        ["Bitrate", item.probedBitrate > 0 ? `${(item.probedBitrate / 1000000).toFixed(1)} Mbps` : ""],
        ["Subtitles", (item.embeddedSubtitleTracks || []).map(track => track.label || track.languageCode).filter(Boolean).join(" · ")],
        ["Studio", item.studio],
        ["Edition", item.edition]
      ].filter(([, value]) => value);
      return `<article class="movie-detail-content">
        <div class="catalog-detail-hero movie-hero">
          <div class="catalog-detail-cover">${poster}</div>
          <div class="movie-hero-copy">
            <span class="catalog-kicker">YOUR MOVIE LIBRARY</span>
            <h2>${escapeHTML(title)}</h2>
            <p class="catalog-detail-meta">${escapeHTML(meta || "Ready to watch")}</p>
            ${metadata?.description ? `<p class="movie-description">${escapeHTML(metadata.description)}</p>` : ""}
            ${progress}
            ${plan ? `<div class="actions"><button type="button" class="primary" data-action="play-item" data-id="${escapeHTML(item.id)}">${escapeHTML(playLabel)}</button></div><p class="movie-play-note">Playback continues while you browse.</p>` : `<p class="not-playable">This format needs a native player.</p>`}
          </div>
        </div>
        <section class="movie-story" aria-label="Synopsis"><h3>About the movie</h3>
          ${synopsis ? `<p class="summary">${escapeHTML(synopsis)}</p>` : `<p class="catalog-detail-empty">No synopsis is indexed yet. Additional movie information loads here when available.</p>`}
        </section>
        ${movieMetadataMarkup(item)}
        ${tags ? `<div class="tagrow movie-tags" aria-label="Library tags">${tags}</div>` : ""}
        <details class="movie-file-details"><summary>Playback &amp; file details</summary>
          <dl>${facts.map(([label, value]) => `<div><dt>${escapeHTML(label)}</dt><dd>${escapeHTML(value)}</dd></div>`).join("")}</dl>
          <a href="${escapeHTML(api("/stream/" + item.id))}" target="_blank" rel="noopener">Open in a native player ↗</a>
          ${editionsHTML(item)}
        </details>
      </article>`;
    }

    // The movie catalog has its own renderer, so it needs its own curated
    // rails rather than sharing the generic one.
    function curatedMovieShelves() {
      return curatedShelves(CURATED_KINDS.movie)
        .map(shelf => {
          const cards = shelf.records.slice(0, 18).map(record => cardHTML(record.item)).join("");
          return `<section class="web-rail">
            <div class="web-rail-heading">
              <div><h2>${escapeHTML(shelf.list.name)}</h2><p class="sub">${escapeHTML(curatedShelfSub(shelf))}</p></div>
              ${curatedShelfControl(shelf)}
            </div>
            <div class="catalog-strip">${cards}</div>
          </section>`;
        })
        .join("");
    }

    function renderMovieCatalog(source) {
      const layout = $("#movieCatalog");
      const rails = $("#movieRails");
      const detail = $("#movieDetailBody");
      if (!layout || !rails || !detail) return;
      const groups = movieShelfGroups(source);
      const selected = groups.full.find(item => item.id === selectedMovieID) || movieSpotlight(source);
      selectedMovieID = selected?.id || null;
      const shelf = (title, subtitle, list, full = false) => list.length ? `
        <section class="web-rail">
          <h2>${escapeHTML(title)}</h2><p class="sub">${escapeHTML(subtitle)}</p>
          <div class="${full ? "catalog-shelf" : "catalog-strip"}">${list.map(cardHTML).join("")}</div>
        </section>` : "";
      const fullShelf = movieShelfExpanded ? groups.full : groups.full.slice(0, 96);
      const fullShelfToggle = groups.full.length > fullShelf.length
        ? `<div class="catalog-more"><button type="button" data-action="expand-movie-shelf">Show all ${groups.full.length.toLocaleString()} movies</button></div>`
        : movieShelfExpanded && groups.full.length > 96
          ? `<div class="catalog-more"><button type="button" data-action="collapse-movie-shelf">Show a faster shelf</button></div>`
          : "";
      rails.innerHTML = movieContinueShelf() +
        shelf("Featured movies", "newest unwatched films from your shelf", groups.featured.slice(0, 18)) +
        curatedMovieShelves() +
        shelf("Quick watches", "under two hours", groups.quick.slice(0, 18)) +
        shelf("Long-form cinema", "two hours and up", groups.long.slice(0, 18)) +
        shelf("Full movie shelf", `${groups.full.length.toLocaleString()} movies in your catalog`, fullShelf, true) +
        fullShelfToggle +
        (groups.full.length ? "" : `<p class="empty-state">No movies found in this catalog.</p>`);
      detail.innerHTML = selected
        ? movieDetailMarkup(selected)
        : `<p class="catalog-detail-empty">Choose a movie to see its story and start watching.</p>`;
      requestMovieMetadata(selected);
      layout.classList.toggle("detail-collapsed", movieDetailCollapsed);
      const toggle = $("#movieDetailToggle");
      if (toggle) {
        toggle.textContent = movieDetailCollapsed ? "Expand" : "Collapse";
        toggle.setAttribute("aria-expanded", String(!movieDetailCollapsed));
        toggle.setAttribute("aria-label", movieDetailCollapsed ? "Expand movie detail panel" : "Collapse movie detail panel");
      }
    }

    function openMovieDetail(id) {
      if (!items.some(item => item.id === id)) return;
      selectedMovieID = id;
      movieDetailCollapsed = false;
      renderMovieCatalog(visibleItems());
    }

    function toggleMovieDetail() {
      movieDetailCollapsed = !movieDetailCollapsed;
      renderMovieCatalog(visibleItems());
    }

    // Lists and curated shelves are a whole-catalog feature, not a books-only
    // one. The panel stays open on every browsing tab; Storage and Optimize are
    // the only pages that have no use for a queue.
    function renderReadingLists() {
      const panel = $("#listsPanel");
      if (!panel) return;
      const visible = listsPageOpen || !["storage", "optimize", "bookmarks", "audiobooks"].includes(activeTab);
      panel.hidden = !visible;
      if (visible) renderLists();
    }

    function render() {
      const storage = activeTab === "storage";
      const optimize = activeTab === "optimize";
      const bookmarksPage = activeTab === "bookmarks";
      const bookTab = ["audiobooks", "books"].includes(activeTab);
      const listsPage = listsPageOpen && bookTab;
      document.body.classList.toggle("audiobook-mode", activeTab === "audiobooks");
      const filtersOpen = audiobookFiltersExpanded || selectedFacetValues.size > 0 || ($("#coverFilter")?.value || "all") !== "all";
      const filterToggle = $("#audiobookFilterToggle");
      if (filterToggle) { filterToggle.hidden = activeTab !== "audiobooks" || listsPage; filterToggle.setAttribute("aria-expanded", String(filtersOpen)); filterToggle.textContent = filtersOpen ? "Hide filters" : "Filters"; }
      $("#filterRow")?.classList.toggle("audiobook-filters-open", filtersOpen);
      const watchedFilter = $("#watched");
      if (watchedFilter?.options) { const labels = activeTab === "audiobooks" ? ["All books", "Not finished", "Finished"] : ["All", "Unwatched", "Watched"]; [...watchedFilter.options].forEach((option,index)=>{if(labels[index])option.textContent=labels[index]}); watchedFilter.setAttribute("aria-label", activeTab === "audiobooks" ? "Listening status" : "Watched filter"); }
      const coverFilter = $("#coverFilter");
      if (coverFilter) coverFilter.hidden = activeTab !== "audiobooks" || listsPage || bookmarksPage || !filtersOpen;
      for (const selector of ["#q", "#watched", "#sort"]) {
        const control = $(selector);
        if (control) control.hidden = listsPage || bookmarksPage;
      }
      if (listsPage || bookmarksPage) $("#mobileFilterToggle").hidden = true;
      $("#bookmarksPanel").hidden = !bookmarksPage;
      document.body.classList.toggle("bookmarks-mode", bookmarksPage);
      const bookAreaNav = $("#bookAreaNav");
      if (bookAreaNav) {
        bookAreaNav.hidden = !bookTab;
        for (const button of bookAreaNav.querySelectorAll("[data-book-view]")) {
          const active = (listsPageOpen ? "lists" : "library") === button.dataset.bookView;
          button.classList.toggle("active", active);
          if (active) button.setAttribute("aria-current", "page");
          else button.removeAttribute("aria-current");
        }
      }
      let bookPage = selectedBookID
        ? items.find(item => item.id === selectedBookID && item.kind === "audiobook" && !item.isPlaceholder)
        : null;
      if (selectedBookID && !bookPage) {
        selectedBookID = null;
        bookPageReturnHash = "";
        syncHash(false);
      }
      document.body.classList.toggle("book-detail-mode", !!bookPage);
      $("#bookDetailPage").hidden = !bookPage;
      if (bookPage) {
        for (const selector of ["#q", "#watched", "#sort", "#coverFilter"]) { const control=$(selector); if(control)control.hidden=true; }
        if (bookAreaNav) bookAreaNav.hidden = true;
        document.body.classList.remove("storage-mode", "optimize-mode", "mobile-filters-open");
        $("#storagePanel").hidden = true;
        $("#optimizationPage").hidden = true;
        $("#continueRow").hidden = true;
        $("#railsRow").hidden = true;
        $("#movieCatalog").hidden = true;
        $("#backRow").hidden = true;
        $("#grid").hidden = true;
        $("#seasonList").hidden = true;
        $("#pager").hidden = true;
        $("#listsPanel").hidden = true;
        $("#bookmarksPanel").hidden = true;
        renderBookDetail(bookPage);
        return;
      }
      document.body.classList.toggle("storage-mode", storage);
      document.body.classList.toggle("optimize-mode", optimize);
      if (bookmarksPage) {
        document.title = "Bookmarks · TM Sonder";
        document.body.classList.remove("storage-mode", "optimize-mode", "mobile-filters-open");
        $("#filterRow").hidden = true;
        $("#storagePanel").hidden = true;
        $("#optimizationPage").hidden = true;
        $("#continueRow").hidden = true;
        $("#railsRow").hidden = true;
        $("#movieCatalog").hidden = true;
        $("#backRow").hidden = true;
        $("#grid").hidden = true;
        $("#seasonList").hidden = true;
        $("#pager").hidden = true;
        $("#listsPanel").hidden = true;
        $("#bookmarksPanel").hidden = false;
        renderBookmarksPage();
        return;
      }
      $("#storagePanel").hidden = !storage;
      renderReadingLists();
      $("#optimizationPage").hidden = !optimize;
      if (listsPage) {
        $("#filterRow").hidden = true;
        updateMobileFilterToggle();
        $("#continueRow").hidden = true;
        $("#railsRow").hidden = true;
        $("#movieCatalog").hidden = true;
        $("#backRow").hidden = true;
        $("#grid").hidden = true;
        $("#seasonList").hidden = true;
        $("#pager").hidden = true;
        $("#storagePanel").hidden = true;
        $("#optimizationPage").hidden = true;
        $("#listsPanel").hidden = false;
        return;
      }
      $("#grid").hidden = storage || optimize;
      $("#pager").hidden = storage || optimize;
      $("#seasonList").hidden = storage || optimize;
      const movieCatalog = $("#movieCatalog");
      if (movieCatalog) movieCatalog.hidden = true;
      if (storage) { renderStorage(); return; }
      if (optimize) {
        $("#continueRow").hidden = true;
        $("#backRow").hidden = true;
        return;
      }
      $("#railsRow").hidden = true;
      if (openShow) { renderShowPage(); return; }

      const visible = visibleItems();
      const list = activeTab === "all" ? mainPageEntries(visible) : visible;
      // Rails is the shared home/library experience. Search, facets, and
      // watched filters intentionally fall back to the complete result grid
      // so every matching item remains easy to inspect. Classic skips the
      // shelf rows and keeps the original grid-first browser.
      const railsActive = libraryLayout === "rails" &&
        ["all", "movies", "tvshows", "documentaries", "audiobooks", "books"].includes(activeTab) &&
        $("#q").value.trim() === "" && selectedFacetValues.size === 0 &&
        $("#watched").value === "all" && !openShow;
      const railsRow = $("#railsRow");
      railsRow.hidden = true;
      if (railsActive && activeTab === "movies" && movieCatalog) {
        $("#continueRow").hidden = true;
        $("#grid").hidden = true;
        $("#pager").hidden = true;
        $("#seasonList").hidden = true;
        renderMovieCatalog(visible);
        movieCatalog.hidden = false;
        return;
      }
      if (railsActive) {
        const byUpdated = (a, b) => (progressForItem(b)?.updatedAt || "")
          .localeCompare(progressForItem(a)?.updatedAt || "");
        const shelfHeading = (title, sub, control = "") => `
          <div class="web-rail-heading">
            <div><h2>${escapeHTML(title)}</h2><p class="sub">${escapeHTML(sub)}</p></div>
            ${control}
          </div>`;
        const railStrip = (title, sub, cards, control = "") => cards.length ? `
          <section class="web-rail">${shelfHeading(title, sub, control)}
          <div class="grid rail-mode">${cards.join("")}</div></section>` : "";
        const browseAll = (tab, label = "Browse all") =>
          `<button type="button" class="rail-browse" data-action="browse-tab" data-tab="${escapeHTML(tab)}">${label}</button>`;
        // Curated rails, in one place, so every catalog gets the same treatment
        // and a shelf that is already saved says so instead of offering again.
        const curatedRails = (kinds, count = 2) => curatedShelves(kinds, count)
          .map(shelf => railStrip(shelf.list.name, curatedShelfSub(shelf), curatedShelfCards(shelf), curatedShelfControl(shelf)))
          .join("");
        const fullShelf = (title, sub, cards, renderCard, extraClass = "") => {
          if (!cards.length) return "";
          const shown = cards.slice(0, libraryShelfLimit);
          const toggle = cards.length > shown.length
            ? `<div class="catalog-more"><button type="button" data-action="expand-library-shelf">Show more · ${shown.length.toLocaleString()} of ${cards.length.toLocaleString()}</button></div>`
            : libraryShelfLimit > 96
              ? `<div class="catalog-more"><button type="button" data-action="collapse-library-shelf">Show less</button></div>`
              : "";
          return `<section class="web-rail ${extraClass}">${shelfHeading(title, sub)}
            <div class="catalog-shelf">${shown.map(renderCard).join("")}</div>${toggle}</section>`;
        };
        const fresh = source => source
          .filter(i => !isWatched(progressForItem(i), i) && !inProgress(progressForItem(i), i))
          .sort((a, b) => (b.year || 0) - (a.year || 0) || (a.title || "").localeCompare(b.title || ""));
        const showGroups = source => buildShowGroups(new Set(source.filter(i => i.kind === "tvShow").map(i => i.id)));
        const tabLabel = ({ documentaries:"Documentaries", audiobooks:"Audiobooks", books:"Books" })[activeTab] || "Library";
        let blocks = "";
        if (activeTab === "all") {
          const cont = visible.filter(i => inProgress(progressForItem(i), i)).sort(byUpdated).slice(0, 12);
          const movies = visible.filter(i => i.kind === "movie").slice(0, 12);
          const shows = showGroups(visible).slice(0, 12);
          const documentaries = visible.filter(i => i.kind === "documentary").slice(0, 12);
          const audiobooks = visible.filter(i => i.kind === "audiobook").slice(0, 12);
          const books = visible.filter(i => i.kind === "ebook").slice(0, 12);
          blocks = railStrip("Continue Watching", `${cont.length} in progress`, cont.map(cardHTML)) +
                   curatedRails(allListKinds()) +
                   railStrip("Movies", `${movies.length} in the shelf`, movies.map(cardHTML), browseAll("movies")) +
                   railStrip("TV Shows", `${shows.length} shows in the shelf`, shows.map(showCardHTML), browseAll("tvshows")) +
                   railStrip("Documentaries", `${documentaries.length} in the shelf`, documentaries.map(cardHTML), browseAll("documentaries")) +
                   railStrip("Audiobooks", `${audiobooks.length} titles in the shelf`, audiobooks.map(cardHTML), browseAll("audiobooks")) +
                   railStrip("Books", `${books.length} titles in the shelf`, books.map(cardHTML), browseAll("books"));
        } else if (activeTab === "tvshows") {
          const shows = showGroups(visible);
          const showProg = s => {
            let prog = null, started = false;
            for (const eps of s.seasons.values()) for (const e of eps) {
              const p = progressFor(e.id);
              if (inProgress(p, e)) { prog = p; started = true; }
            }
            return { prog, started };
          };
          const cont = shows.filter(s => showProg(s).started)
            .sort((a, b) => (showProg(b).prog?.updatedAt || "").localeCompare(showProg(a).prog?.updatedAt || "")).slice(0, 10);
          const unstarted = shows.filter(s => !showProg(s).started).slice(0, 12);
          blocks = railStrip("Continue Watching", `${cont.length} shows in progress`, cont.map(showCardHTML)) +
                   railStrip("Unstarted", "nothing played yet", unstarted.map(showCardHTML)) +
                   curatedRails(CURATED_KINDS.tv) +
                   fullShelf("All TV shows", `${shows.length.toLocaleString()} shows in your catalog`, shows, showCardHTML);
        } else if (activeTab === "audiobooks") {
          const { continuing, bookmarked } = listeningShelves(visible);
          blocks = `<section class="listening-intro"><p>YOUR AUDIOBOOKS</p><h1>A little time. A good book.</h1><span>${visible.length.toLocaleString()} titles in your library${continuing.length ? ` · ${continuing.length} in progress` : ""}</span></section>` +
            (continuing.length ? `<section class="listening-section"><div class="web-rail-heading"><div><h2>Continue listening</h2><p class="sub">Pick up where you left off.</p></div></div><div class="listening-grid">${continuing.map(listeningCardHTML).join("")}</div></section>` : "") +
            railStrip("Saved for later", "Your bookmarks, ready when you are.", bookmarked.map(cardHTML)) +
            fullShelf("All audiobooks", "Choose a title to see its details, or use search to find your next listen.", visible, cardHTML, "audiobook-catalog");
        } else {
          const cont = visible.filter(i => inProgress(progressForItem(i), i)).sort(byUpdated).slice(0, 10);
          const picks = fresh(visible).slice(0, 12);
          const continueLabel = activeTab === "audiobooks" ? "Continue Listening" : activeTab === "books" ? "Continue Reading" : "Continue Watching";
          const upNextLabel = activeTab === "audiobooks" ? "Up Next" : activeTab === "books" ? "Next Reads" : "Unwatched Picks";
          const upNextSub = activeTab === "audiobooks" ? "unstarted titles from your shelves" : activeTab === "books" ? "unstarted books from your shelves" : "newest unwatched titles";
          const fullLibrary = fullShelf(
            `All ${tabLabel}`, `${visible.length.toLocaleString()} titles in your catalog`,
            visible, cardHTML, activeTab === "books" ? "book-catalog-rail" : "",
          );
          blocks = railStrip(continueLabel, `${cont.length} in progress`, cont.map(cardHTML)) +
                   railStrip(upNextLabel, upNextSub, picks.map(cardHTML)) +
                   curatedRails(tabCatalogKinds()) +
                   fullLibrary;
        }
        if (blocks) {
          document.querySelector("#railsBlocks").innerHTML = blocks;
          railsRow.hidden = false;
          $("#continueRow").hidden = true;
          $("#grid").hidden = true;
          $("#pager").hidden = true;
          $("#seasonList").hidden = true;
          return;
        }
      }
      const continuing = items.filter(i =>
        ["movie","tvShow","documentary"].includes(i.kind) &&
        inProgress(progressForItem(i), i))
        .sort((a,b)=>(progressByID.get(b.id)?.updatedAt || "").localeCompare(
                      progressByID.get(a.id)?.updatedAt || ""));

      $("#continueRow").hidden = activeTab === "movies" ? !movieContinueShelf() : libraryLayout === "rails" || continuing.length === 0 || activeTab !== "all";
      if (!$("#continueRow").hidden) {
        $("#continueRow > h2").hidden = activeTab === "movies";
        $("#continueGrid").innerHTML = activeTab === "movies" ? movieContinueShelf() : continuing.map(i => cardHTML(i)).join("");
      }

      const grid = $("#grid");
      const pager = $("#pager");
      const seasons = $("#seasonList");
      seasons.innerHTML = "";

      // TV Shows tab: group episodes into clickable show folders.
      if (activeTab === "tvshows") {
        const visibleIDs = new Set(visible.filter(i => i.kind === "tvShow").map(i => i.id));
        let shows = buildShowGroups(visibleIDs);
        const term = $("#q").value.trim().toLowerCase();
        if (term) shows = shows.filter(s => matchesLibrarySearch(term, [s.name, s.searchText]));
        grid.className = "grid";
        const episodeCount = shows.reduce((count, show) =>
          count + Array.from(show.seasons.values()).reduce((n, eps) => n + eps.length, 0), 0);
        pager.innerHTML = `<span class="pageinfo">${shows.length.toLocaleString()} show${shows.length===1?"":"s"} • ${episodeCount.toLocaleString()} episode${episodeCount===1?"":"s"}</span>`;
        if (shows.length === 0) {
          grid.innerHTML = `<div class="empty-state">No shows yet. Add a TV Shows library with Show Name/Season XX/Episode files.</div>`;
          return;
        }
        grid.innerHTML = shows.map(showCardHTML).join("");
        return;
      }

      // Kind tabs with no content get a specific hint instead of a generic
      // "no matches" (e.g. no Documentaries library configured).
      const tabHints = {
        documentaries: "No documentaries yet. Add a Documentaries library in Settings.",
        audiobooks: "No audiobooks yet. Add an Audiobooks library in Settings, or open the Audiobook player from the app menu.",
        books: "No books yet. Add a Books library in Settings.",
      };
      if (list.length === 0 && tabHints[activeTab]) {
        grid.className = "";
        grid.innerHTML = `<div class="empty-state">${tabHints[activeTab]}</div>`;
        pager.innerHTML = "";
        return;
      }

      if (list.length === 0) {
        grid.className = "";
        grid.innerHTML = `<div class="empty-state">No matches. Adjust filters or add media to your libraries.</div>`;
        pager.innerHTML = "";
        return;
      }
      grid.className = "grid";

      const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
      if (currentPage > totalPages) currentPage = totalPages;
      if (currentPage < 1) currentPage = 1;
      const pageItems = list.slice((currentPage-1)*PAGE_SIZE, currentPage*PAGE_SIZE);

      grid.innerHTML = pageItems.map(i => i.show ? showCardHTML(i.show) : cardHTML(i, { showTitle:false })).join("");

      if (totalPages > 1 || list.length > PAGE_SIZE) {
        pager.innerHTML = `
          <button ${currentPage<=1?"disabled":""} data-action="goto-page" data-page="${currentPage-1}" aria-label="Previous page">‹ Prev</button>
          <span class="pageinfo">Page ${currentPage} of ${totalPages} — ${list.length.toLocaleString()} ${selectedFacetValues.size ? "filtered " : ""}titles</span>
          <button ${currentPage>=totalPages?"disabled":""} data-action="goto-page" data-page="${currentPage+1}" aria-label="Next page">Next ›</button>`;
      } else {
        pager.innerHTML = `<span class="pageinfo">${list.length.toLocaleString()} ${selectedFacetValues.size ? "filtered " : ""}title${list.length===1?"":"s"}</span>`;
      }
    }

    let storageData = null;
    let storageLoading = false;
    let storageScanStatus = "";
    let insightsData = null;
    let insightsLibraryID = "";
    let insightsKind = "";
    let insightsRequestGeneration = 0;
    let insightsLoadedAt = 0;
    let insightsLoading = false;
    const insightsKindLabels = {movie:"Movies",tvShow:"TV episodes",documentary:"Documentaries",audiobook:"Audiobooks",ebook:"Books"};
    function insightsBytes(value) {
      let n = Math.max(0, Number(value) || 0);
      if (n < 1024) return `${n.toFixed(0)} B`;
      const units = ["KiB","MiB","GiB","TiB","PiB"];
      let i = -1; do { n /= 1024; i++; } while (n >= 1024 && i < units.length - 1);
      return `${n.toFixed(n >= 100 ? 0 : n >= 10 ? 1 : 2)} ${units[i]}`;
    }
    function insightsCount(value) { return Math.max(0, Number(value) || 0).toLocaleString(); }
    function insightsTime(value) {
      const n = Math.max(0, Number(value) || 0);
      return n >= 3600 ? `${(n / 3600).toFixed(1)} h` : n >= 60 ? `${Math.round(n / 60)} min` : `${Math.round(n)} s`;
    }
    function insightsLatency(value, count) {
      if (!count) return "—";
      const n = Math.max(0, Number(value) || 0);
      return n < 1 ? `${(n * 1000).toFixed(1)} µs` : `${n.toFixed(2)} ms`;
    }
    function insightItemButton(row) {
      return `<button type="button" class="insights-item" data-action="open-detail" data-id="${escapeHTML(row.id)}">${escapeHTML(row.title || "Untitled")}</button><small>${escapeHTML(insightsKindLabels[row.kind] || row.kind)}${row.files > 1 ? ` · ${row.files} files` : ""}</small>`;
    }
    function insightsTable(headers, rows, empty) {
      return rows.length ? `<div class="insights-table-wrap"><table class="insights-table"><thead><tr>${headers.map(label => `<th scope="col">${escapeHTML(label)}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>` : `<p class="insights-empty">${escapeHTML(empty)}</p>`;
    }
    function insightsMarkup(data) {
      const totals = data.totals || {}, activity = data.activity || {}, metrics = data.catalogAccess || {};
      const libraries = data.configuredLibraries || data.libraries || [];
      const sizes = data.kinds || [];
      const allBytes = Math.max(1, Number(totals.bytes) || 0);
      const topGenres = (data.genres || []).slice(0, 15);
      const maxGenre = Math.max(1, ...topGenres.map(genre => Number(genre.titles) || 0));
      const largest = (data.largestTitles || []).slice(0, 10).map(row => `<tr><td>${insightItemButton(row)}</td><td class="insights-number">${insightsBytes(row.bytes)}</td></tr>`);
      const files = (data.largestFiles || []).slice(0, 10).map(row => `<tr><td>${insightItemButton(row)}${row.name ? `<small>${escapeHTML(row.name)}</small>` : ""}</td><td class="insights-number">${insightsBytes(row.bytes)}</td></tr>`);
      const accessed = (activity.mostAccessed || []).slice(0, 10).map(row => `<tr><td>${insightItemButton(row)}</td><td class="insights-number">${insightsCount(row.sessions)}</td><td class="insights-number">${insightsTime(row.activeSeconds)}</td></tr>`);
      const operationLabels = {get:"Read one entry",items:"Read public catalog",internalItems:"Read catalog snapshot",progress:"Read progress"};
      const metricRows = (metrics.operations || []).map(row => `<tr><th scope="row">${escapeHTML(operationLabels[row.operation] || row.operation)}</th><td class="insights-number">${insightsCount(row.count)}</td><td class="insights-number">${insightsLatency(row.averageMs,row.count)}</td><td class="insights-number">${insightsLatency(row.maxMs,row.count)}</td><td class="insights-number">${insightsLatency(row.lastMs,row.count)}</td></tr>`);
      const byLibrary = (data.libraries || []).filter(row => (!insightsLibraryID || row.id === insightsLibraryID) && (!insightsKind || row.kind === insightsKind || row.files > 0)).map(row => `<tr><th scope="row">${escapeHTML(row.name || "Library")}</th><td class="insights-number">${insightsCount(row.titles)}</td><td class="insights-number">${insightsCount(row.files)}</td><td class="insights-number">${insightsBytes(row.bytes)}</td></tr>`);
      return `<div class="storage-heading"><div><p class="insights-kicker">YOUR CATALOG</p><h2>Catalog insights</h2><p>See what you have, what takes space, and what you return to.</p></div><div class="insights-actions"><button type="button" data-action="refresh-insights">Refresh</button><button id="storageScanBtn" class="storage-scan" data-action="scan-storage">Scan libraries</button></div></div>
        <div class="insights-scope"><label>Library<select id="insightsLibrary"><option value="">All libraries</option>${libraries.map(lib => `<option value="${escapeHTML(lib.id)}"${insightsLibraryID === lib.id ? " selected" : ""}>${escapeHTML(lib.name)}</option>`).join("")}</select></label><label>Media type<select id="insightsKind"><option value="">All media</option>${Object.entries(insightsKindLabels).map(([key,label]) => `<option value="${key}"${insightsKind === key ? " selected" : ""}>${escapeHTML(label)}</option>`).join("")}</select></label><p id="insightsStatus" role="status" aria-live="polite">Updated ${escapeHTML(data.generatedAt ? new Date(data.generatedAt).toLocaleTimeString() : "just now")}</p></div>
        <p id="storageScanStatus" role="status">${escapeHTML(storageScanStatus)}</p>
        <div class="storage-metrics insights-metrics"><div><strong>${insightsCount(totals.titles)}</strong><span>Catalog entries</span></div><div><strong>${insightsCount(totals.files)}</strong><span>Indexed files</span></div><div><strong>${insightsBytes(totals.bytes)}</strong><span>Indexed media</span></div><div><strong>${insightsCount(data.totalGenreCount || (data.genres || []).length)}</strong><span>Recorded genres</span></div><div><strong>${insightsCount(activity.sessions)}</strong><span>Your recorded sessions</span></div><div><strong>${insightsTime(activity.activeSeconds)}</strong><span>Your listening & reading time</span></div></div>
        <p class="insights-note">Audiobook parts count as one entry. Film versions and TV episodes count separately. Sizes come from the catalog index, not a fresh disk scan.${totals.unknownSizeFiles ? ` Size is missing for ${insightsCount(totals.unknownSizeFiles)} files.` : ""}</p>
        <div class="insights-grid">
          <section class="insights-panel"><div class="insights-panel-head"><h3>Storage by media type</h3><span>${insightsBytes(totals.bytes)}</span></div><div class="insights-bars">${sizes.map(row => `<div class="insights-bar"><div><strong>${escapeHTML(insightsKindLabels[row.kind] || row.kind)}</strong><span>${insightsBytes(row.bytes)} · ${insightsCount(row.files)} files</span></div><meter min="0" max="${allBytes}" value="${Math.max(0,Number(row.bytes) || 0)}" aria-label="${escapeHTML(insightsKindLabels[row.kind] || row.kind)} storage"></meter></div>`).join("") || `<p class="insights-empty">No indexed media in this selection.</p>`}</div><details class="insights-details"><summary>Library breakdown</summary>${insightsTable(["Library","Entries","Files","Size"],byLibrary,"No libraries in this selection.")}</details></section>
          <section class="insights-panel"><div class="insights-panel-head"><h3>Genres in this catalog</h3><span>Entries · not files</span></div><div class="insights-bars">${topGenres.map(genre => `<div class="insights-bar"><div><strong>${escapeHTML(genre.name)}</strong><span>${insightsCount(genre.titles)}</span></div><meter min="0" max="${maxGenre}" value="${Math.max(0, Number(genre.titles)||0)}" aria-label="${escapeHTML(genre.name)} entries"></meter></div>`).join("") || `<p class="insights-empty">No curated genre metadata in this selection.</p>`}</div><p class="insights-note">${insightsCount(totals.missingGenreTitles)} entries have no recorded genre. Entries may have several genres, so counts overlap.${(data.totalGenreCount || data.genres?.length || 0) > 15 ? ` Showing the 15 most common of ${insightsCount(data.totalGenreCount || data.genres.length)} genres.` : ""}</p></section>
          <section class="insights-panel"><div class="insights-panel-head"><h3>Largest entries</h3><span>Top 10 · total source size</span></div>${insightsTable(["Entry","Size"],largest,"No indexed sizes in this selection.")}<details class="insights-details"><summary>Largest individual files</summary>${insightsTable(["File","Size"],files,"No indexed files in this selection.")}</details></section>
          <section class="insights-panel"><div class="insights-panel-head"><h3>Most accessed by you</h3><span>Recorded sessions</span></div>${insightsTable(["Entry","Sessions","Time spent"],accessed,"No recorded listening or reading sessions in this selection yet.")}<p class="insights-note">${escapeHTML(activity.label || "Your recorded listening & reading")}. Counts use saved playback/reading sessions, not streaming requests. Time spent uses active wall-clock time. Activity before session recording is unavailable.</p></section>
        </div>
        <section class="insights-panel insights-performance"><div class="insights-panel-head"><div><p class="insights-kicker">SERVER PERFORMANCE</p><h3>Catalog read latency</h3></div><span>Server-wide · since startup</span></div><p class="insights-note">In-memory catalog backed by JSON files. Measured reads include lock wait and copying; these are not SQL query or disk-write timings. ${metrics.startedAt ? `Counters started ${escapeHTML(new Date(metrics.startedAt).toLocaleString())}.` : ""}</p>${insightsTable(["Operation","Reads","Average","Maximum","Last"],metricRows,"No read timing samples yet.")}</section>
        <details class="insights-panel insights-folder-details"><summary>Browse indexed folders</summary><p class="insights-note">Folder sizes are from the last scan. Only the selected library and media type are shown.</p><div id="insightsFolders"></div></details>`;
    }
    async function renderStorage(force = false) {
      const panel = $("#storagePanel");
      if (insightsLoading && !force) return;
      if (!force && insightsData && Date.now() - insightsLoadedAt < 15000) { panel.innerHTML = insightsMarkup(insightsData); return; }
      const generation = ++insightsRequestGeneration;
      insightsLoading = true;
      if (!insightsData) panel.innerHTML = '<p class="insights-empty" role="status">Reading catalog insights…</p>';
      else { const status = $("#insightsStatus"); if (status) status.textContent = "Refreshing insights…"; }
      panel.setAttribute("aria-busy", "true");
      const query = new URLSearchParams();
      if (insightsLibraryID) query.set("libraryID",insightsLibraryID);
      if (insightsKind) query.set("kind",insightsKind);
      try {
        const response = await fetch(api(`/api/library/insights${query.size ? `?${query}` : ""}`));
        if (!response.ok) throw new Error("Could not load catalog insights.");
        const data = await response.json();
        if (generation !== insightsRequestGeneration) return;
        insightsData = data; insightsLoadedAt = Date.now();
        panel.innerHTML = insightsMarkup(data);
        if (activeTab === "storage") document.title = "Catalog insights · TM Sonder";
      } catch (error) {
        if (generation !== insightsRequestGeneration) return;
        if (insightsData) { const status = $("#insightsStatus"); if (status) status.textContent = "Refresh failed. Previous snapshot is still shown."; }
        else panel.innerHTML = `<p class="insights-empty" role="alert">${escapeHTML(error.message)}</p><button type="button" data-action="refresh-insights">Retry</button>`;
      } finally { if (generation === insightsRequestGeneration) { insightsLoading = false; panel.setAttribute("aria-busy","false"); } }
    }
    on("#storagePanel", "change", event => {
      if (event.target.id === "insightsLibrary") insightsLibraryID = event.target.value;
      else if (event.target.id === "insightsKind") insightsKind = event.target.value;
      else return;
      insightsLoadedAt = 0;
      void renderStorage(true);
    });
    $("#storagePanel").addEventListener("toggle", event => {
      if (event.target.classList.contains("insights-folder-details") && event.target.open) void renderStorageFolders();
    }, true);

    function insightsFolderScope(node, kind) {
      if (!kind) return node;
      const files = (node.files || []).filter(file => file.kind === kind);
      const children = (node.children || []).map(child => insightsFolderScope(child, kind)).filter(child => child.itemCount > 0);
      return {...node, files, children,
        itemCount: files.length + children.reduce((sum, child) => sum + child.itemCount, 0),
        sizeBytes: files.reduce((sum, file) => sum + (Number(file.sizeBytes) || 0), 0) + children.reduce((sum, child) => sum + child.sizeBytes, 0)};
    }
    async function renderStorageFolders() {
      const panel = $("#insightsFolders");
      if (!storageData && !storageLoading) {
        storageLoading = true;
        panel.innerHTML = '<div class="empty-state">Reading indexed storage…</div>';
        try {
          const response = await fetch(api("/api/library/storage"));
          if (!response.ok) throw new Error("Storage summary unavailable");
          storageData = await response.json();
        } catch {
          panel.innerHTML = '<div class="empty-state">Could not load storage details.</div>';
          storageLoading = false;
          return;
        }
        storageLoading = false;
      }
      if (!storageData) return;
      const data = storageData;
      const fmt = n => {
        n = Number(n) || 0;
        if (n < 1024) return `${n} B`;
        const units = ["KB","MB","GB","TB","PB"];
        let i = -1; do { n /= 1024; i++; } while (n >= 1024 && i < units.length - 1);
        return `${n.toFixed(n >= 100 ? 0 : n >= 10 ? 1 : 2)} ${units[i]}`;
      };
      const folderHTML = node => {
        const summary = `<span class="storage-name">📁 ${escapeHTML(node.name || "Library root")}</span>
          <span class="storage-meta">${Number(node.itemCount || 0).toLocaleString()} files · ${fmt(node.sizeBytes)}</span>`;
        const contents = [
          ...(node.children || []).map(folderHTML),
          ...(node.files || []).map(file => `<div class="storage-file"><span>▤ ${escapeHTML(file.name)}</span><span>${fmt(file.sizeBytes)}</span></div>`)
        ].join("");
        return `<details class="storage-folder"><summary>${summary}</summary><div class="storage-children">${contents || '<p class="storage-empty">No indexed files here.</p>'}</div></details>`;
      };
      const libraries = (data.libraries || []).filter(lib => !insightsLibraryID || lib.id === insightsLibraryID).map(lib => ({...lib,root: insightsFolderScope(lib.root, insightsKind)})).filter(lib => !insightsKind || lib.root.itemCount > 0);
      panel.innerHTML = `<div class="storage-libraries">${libraries.map(lib => `<section class="storage-library"><div class="storage-library-head"><strong>${escapeHTML(lib.name)}</strong><span>${fmt(lib.root.sizeBytes)} · ${Number(lib.root.itemCount || 0).toLocaleString()} files</span></div>${folderHTML(lib.root)}</section>`).join("") || '<p class="insights-empty">No indexed folders in this selection.</p>'}</div>`;
    }

    function gotoPage(n) { currentPage = n; render(); syncHash(true); window.scrollTo({ top:0 }); }

    function setStorageScanStatus(message, scanning = false) {
      storageScanStatus = message;
      const status = $("#storageScanStatus");
      if (status) status.textContent = message;
      const button = $("#storageScanBtn");
      if (button) {
        button.disabled = scanning;
        button.textContent = scanning ? "Scanning…" : "Scan now";
      }
    }

    async function scanStorageNow() {
      setStorageScanStatus("Starting scan…", true);
      try {
        const response = await fetch(api("/api/settings/rescan"), { method: "POST" });
        if (response.status === 202 || response.status === 409) {
          setStorageScanStatus(response.status === 409 ? "A scan is already running…" : "Scanning your libraries…", true);
          pollStorageScan(0, false);
          return;
        }
        const error = await response.json().catch(() => ({}));
        setStorageScanStatus(error.error || "Could not start the scan.");
      } catch {
        setStorageScanStatus("Could not reach the server to start the scan.");
      }
    }

    function pollStorageScan(attempt, sawScan) {
      setTimeout(async () => {
        try {
          const response = await fetch(api("/api/status"));
          if (!response.ok) throw new Error("Status unavailable");
          const state = await response.json();
          const active = !!state.scanning;
          sawScan = sawScan || active;
          if (active) {
            setStorageScanStatus(`Scanning… ${Number(state.itemsSeen || 0).toLocaleString()} files checked`, true);
            pollStorageScan(attempt + 1, sawScan);
            return;
          }
          // Allow the background scan goroutine to start after the 202 response.
          if (!sawScan && attempt < 3) {
            pollStorageScan(attempt + 1, false);
            return;
          }
          storageData = null; insightsData = null;
          await refreshLibrary();
          if (activeTab === "storage") await renderStorage(true);
          const result = state.lastResult || {};
          setStorageScanStatus(`Scan complete · ${Number(state.itemCount || 0).toLocaleString()} items · ${Number(result.added || 0)} added · ${Number(result.updated || 0)} updated · ${Number(result.removed || 0)} removed`);
        } catch {
          if (attempt < 300) pollStorageScan(attempt + 1, sawScan);
          else setStorageScanStatus("Scan status unavailable. Check the server dashboard.");
        }
      }, 1000);
    }

    // Delegated clicks for grid/episode/edition rows (no inline JS strings).
    document.addEventListener("input", e => {
      const input = e.target.closest("[data-list-book-search]");
      if (input) updateListBookChoices(input);
    });
    document.addEventListener("click", e => {
      const btn = e.target.closest("[data-action]");
      if (!btn) return;
      const act = btn.dataset.action;
      if (act === "scan-storage") scanStorageNow();
      else if (act === "retry-library-load") loadLibrary();
      else if (act === "refresh-insights") { storageData = null; void renderStorage(true); }
      else if (act === "retry-movie-metadata" && btn.dataset.id) {
        const item = items.find(item => item.id === btn.dataset.id);
        if (item) {
          movieMetadataErrors.delete(item.id);
          requestMovieMetadata(item);
          refreshMovieDetail(item);
        }
      }
      else if (act === "toggle-movie-detail") toggleMovieDetail();
      else if (act === "back-book-page") closeBookPage();
      else if (act === "open-series-lists") {
        selectedBookID = null;
        bookPageReturnHash = "";
        detailItemID = null;
        activeTab = "audiobooks";
        listsPageOpen = true;
        selectedListID = null;
        render();
        syncHash(true);
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
      else if (act === "retry-book-chapters" && btn.dataset.id) retryBookChapterCheck(btn.dataset.id);
      else if (["convert-book-m4b", "lookup-book-chapters", "apply-book-chapters", "reset-book-chapters"].includes(act) && btn.dataset.id) void runBookTool(act, btn.dataset.id);
      else if (act === "play-book-chapter" && btn.dataset.id) void playBookDetailChapter(btn.dataset.id, Number(btn.dataset.seconds));
      else if (act === "play-item" && btn.dataset.id) startPlaybackById(btn.dataset.id);
      else if (act === "dismiss-movie-continue" && btn.dataset.id) void setMovieDismissed(btn.dataset.id, true);
      else if (act === "restore-movie-continue" && btn.dataset.id) void setMovieDismissed(btn.dataset.id, false);
      else if (act === "expand-movie-shelf") { movieShelfExpanded = true; renderMovieCatalog(visibleItems()); }
      else if (act === "collapse-movie-shelf") { movieShelfExpanded = false; renderMovieCatalog(visibleItems()); }
      else if (act === "expand-library-shelf") { libraryShelfLimit += 96; render(); }
      else if (act === "collapse-library-shelf") { libraryShelfLimit = 96; render(); }
      else if (act === "browse-tab" && btn.dataset.tab) {
        const target = [...document.querySelectorAll("#tabs button[data-tab]")].find(tab => tab.dataset.tab === btn.dataset.tab);
        target?.click();
      }
      else if (act === "open-detail" && btn.dataset.id) {
        document.querySelector("#peopleDlg")?.close();
        openDetail(btn.dataset.id);
      }
      else if (act === "browse-author-books" && btn.dataset.id) {
        const item = items.find(candidate => candidate.id === btn.dataset.id);
        if (item) browseAuthorBooks(item);
      }
      else if (act === "toggle-reading-queue" && btn.dataset.id) {
        if (btn.classList.contains("card-bookmark")) {
          void toggleCardBookmark(btn);
        } else {
          setBookReadingFlag(btn.dataset.id, "queued", !readingState.queue.includes(btn.dataset.id))
            .catch(error => { const status = $("#bookDetailShareStatus") || $("#detailShareStatus") || $("#bookmarksStatus"); if (status) status.textContent = error.message || "Could not update bookmarks"; });
        }
      }
      else if (act === "toggle-book-like" && btn.dataset.id) {
        setBookReadingFlag(btn.dataset.id, "liked", !readingByID.get(btn.dataset.id)?.likedAt)
          .catch(error => { const status = $("#bookDetailShareStatus") || $("#detailShareStatus"); if (status) status.textContent = error.message || "Could not update like"; });
      }
      else if (act === "share-book" && btn.dataset.id) shareBook(btn.dataset.id);
      else if (act === "move-reading-queue") {
        moveReadingQueue(Number(btn.dataset.index), Number(btn.dataset.direction)).catch(error => {
          const status = $("#readingQueueStatus") || $("#bookmarksStatus"); if (status) status.textContent = error.message || "Could not reorder bookmarks";
        });
      }
      else if (act === "remove-reading-queue" && btn.dataset.id) {
        setBookReadingFlag(btn.dataset.id, "queued", false).catch(error => {
          const status = $("#readingQueueStatus") || $("#bookmarksStatus"); if (status) status.textContent = error.message || "Could not remove bookmark";
        });
      }
      else if (act === "open-show" && btn.dataset.show) openShowPage(btn.dataset.show);
      else if (act === "open-season") { openSeason = Number(btn.dataset.season); render(); syncHash(true); window.scrollTo({top:0}); }
      else if (act === "switch-copy" && btn.dataset.id) switchCopy(btn.dataset.id);
      else if (act === "goto-page") { gotoPage(parseInt(btn.dataset.page, 10)); }
      else if (act === "browse" && btn.dataset.path !== undefined) browseTo(btn.dataset.path);
      else if (act === "filter-facet" && btn.dataset.facetKey && btn.dataset.facetValue) {
        applyFacetFilter(btn.dataset.facetKey, btn.dataset.facetValue);
      }
      else if (act === "use-recommended-list" && btn.dataset.recommendedId) {
        useRecommendedList(btn.dataset.recommendedId);
      }
      else if (act === "export-missing" && btn.dataset.listId) {
        exportMissingList(btn.dataset.listId);
      }
      else if (act === "open-reading-list" && btn.dataset.listId) {
        listsPageOpen = ["audiobooks", "books"].includes(activeTab);
        selectedListID = btn.dataset.listId;
        syncHash(true);
        render();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
      else if (act === "back-to-lists") {
        selectedListID = null;
        syncHash(true);
        listsPageOpen = ["audiobooks", "books"].includes(activeTab);
        render();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
      else if (act === "add-list-item") {
        const card = btn.closest("[data-list-id]");
        const itemID = card?.querySelector("[data-list-select]")?.value;
        const tags = (card?.querySelector("[data-list-tags]")?.value || "").split(",").map(value => value.trim()).filter(Boolean);
        if (!itemID) return;
        listMutation(`/api/lists/${encodeURIComponent(btn.dataset.listId)}/items`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemID, position: -1, tags }) }).catch(error => alert(error.message || "Could not add book"));
      }
      else if (act === "remove-list-item") {
        listMutation(`/api/lists/${encodeURIComponent(btn.dataset.listId)}/items/${encodeURIComponent(btn.dataset.itemId)}`, { method: "DELETE" }).catch(error => alert(error.message || "Could not remove book"));
      }
      else if (act === "toggle-series-list") {
        const list = lists.find(candidate => candidate.id === btn.dataset.listId);
        if (!list) return;
        const tags = (list.tags || []).filter(tag => seriesTextKey(tag) !== "series");
        if (!isSeriesList(list)) tags.push("series");
        listMutation(`/api/lists/${encodeURIComponent(list.id)}`, {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: list.name, description: list.description || "", tags }),
        }).catch(error => alert(error.message || "Could not update series order"));
      }
      else if (act === "delete-list") {
        if (confirm("Delete this reading list? The catalog books will remain.")) listMutation(`/api/lists/${encodeURIComponent(btn.dataset.listId)}`, { method: "DELETE" }).catch(error => alert(error.message || "Could not delete list"));
      }
      else if (act === "move-list-item") {
        const list = lists.find(candidate => candidate.id === btn.dataset.listId);
        if (!list) return;
        const order = (list.itemIDs || []).slice();
        const index = Number(btn.dataset.index);
        const next = btn.dataset.direction === "up" ? index - 1 : index + 1;
        if (index < 0 || next < 0 || next >= order.length) return;
        [order[index], order[next]] = [order[next], order[index]];
        listMutation(`/api/lists/${encodeURIComponent(list.id)}/reorder`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemIDs: order }) }).catch(error => alert(error.message || "Could not reorder list"));
      }
    });

    function editionLabel(c) {
      // Lead with quality: resolution (probed or from the filename), then
      // container, runtime, and edition tag.
      const h = copyHeight(c);
      const quality = h ? (h >= 2160 ? "4K" : h >= 720 ? h + "p" : h + "p") : "";
      const bits = [quality,
        c.format ? "." + String(c.format).toUpperCase() : ""];
      if (c.durationSeconds) bits.push(formatTime(c.durationSeconds));
      if (c.edition) bits.push(String(c.edition));
      return bits.filter(Boolean).join(" · ");
    }
    function editionsHTML(item) {
      const copies = copiesOf(item);
      if (copies.length <= 1) return "";
      return `
      <div class="editions">
        <h4>${copies.length} versions — stream in</h4>
        ${copies.map(c => {
          const cp = progressFor(c.id);
          const cw = isWatched(cp, c);
          const current = c.id === item.id;
          return `
          <button class="ed-row ${current ? "current" : ""}" data-id="${c.id}" data-action="switch-copy"
                  aria-label="Stream copy ${editionLabel(c)}">
            <span class="edwatch">${cw ? "WATCHED" : (cp && cp.seconds > 5 ? "RESUME" : "")}</span>
            <span class="edlabel">${current ? "▶ " : ""}${escapeHTML(editionLabel(c))}</span>
            <span class="edmeta">${current ? "playing" : "switch"}</span>
          </button>`;
        }).join("")}
      </div>`;
    }

    function switchCopy(id) {
      if (activeTab === "movies" && libraryLayout === "rails" && !$("#movieCatalog")?.hidden) {
        selectedMovieID = id;
        renderMovieCatalog(visibleItems());
        return;
      }
      const wasOpen = $("#detail").open;
      openDetail(id, wasOpen);
    }

    function applyFacetFilter(key, value) {
      selectedBookID = null;
      bookPageReturnHash = "";
      activeFacet = key;
      selectedFacetValues.clear();
      selectedFacetValues.add(String(value).toLowerCase());
      facetQuery = "";
      chipsExpanded = false;
      genreCategory = null;
      const search = $("#facetSearch");
      if (search) search.value = "";
      closeDetail();
      renderFacets();
      render();
      syncHash(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }

    function bookSeriesNeighbor(book, direction, emptyLabel) {
      if (!book) {
        return `<div class="book-series-neighbor book-series-edge" aria-label="${escapeHTML(emptyLabel)}"><span class="book-series-neighbor-label">${direction === "previous" ? "← PREVIOUS" : "NEXT →"}</span><strong>${escapeHTML(emptyLabel)}</strong></div>`;
      }
      const title = book.title || "Untitled book";
      const cover = book.posterURL
        ? `<img data-cover-src="${escapeHTML(api(book.posterURL))}" alt="" loading="lazy">`
        : `<span class="book-series-neighbor-cover-empty" aria-hidden="true">${escapeHTML(title.slice(0, 1).toUpperCase() || "B")}</span>`;
      return `<button type="button" class="book-series-neighbor" data-action="open-detail" data-id="${escapeHTML(book.id)}" aria-label="Open ${direction} book: ${escapeHTML(title)}"><span class="book-series-neighbor-label">${direction === "previous" ? "← PREVIOUS" : "NEXT →"}</span><span class="book-series-neighbor-body">${cover}<span><strong>${escapeHTML(title)}</strong><small>${escapeHTML(kindLabel(book.kind))}</small></span></span></button>`;
    }

    function bookSeriesNavigationHTML(item, contexts = resolveBookSeries(item)) {
      if (!contexts.length) {
        return `<section class="book-series-order book-series-order-unset" aria-label="Series and reading order"><div class="book-series-order-head"><div><p class="book-series-kicker">SERIES READING ORDER</p><h3>Not recorded</h3></div><button type="button" class="book-series-set-order" data-action="open-series-lists">Set it up in Lists</button></div><p>No series has been recorded for this book yet. If it belongs to one, create a list and mark it as a series reading order.</p></section>`;
      }
      return contexts.map(context => {
        const orderLabel = context.mode === "list"
          ? `Book ${context.position} of ${context.count} · manual order`
          : context.ordered
            ? `Book ${context.position || context.index + 1} · ${context.count} in your library`
            : "Series found · exact order needs review";
        const previousEmpty = context.mode === "list" ? "First in this list" : "No earlier title in Sonder";
        const nextEmpty = context.mode === "list" ? "Last in this list" : "No later title in Sonder";
        const previous = context.ordered ? context.previous : null;
        const next = context.ordered ? context.next : null;
        const needsOrder = context.mode === "metadata" && !context.ordered;
        return `<section class="book-series-order" aria-label="Reading order for ${escapeHTML(context.name)}"><div class="book-series-order-head"><div><p class="book-series-kicker">SERIES READING ORDER</p><h3>${escapeHTML(context.name)}</h3><p class="book-series-position">${escapeHTML(orderLabel)}</p></div>${needsOrder ? `<button type="button" class="book-series-set-order" data-action="open-series-lists">Set exact order</button>` : `<span class="book-series-order-source">${context.mode === "list" ? "Your ordered list" : "From book metadata"}</span>`}</div><div class="book-series-neighbors">${bookSeriesNeighbor(previous, "previous", previousEmpty)}<span class="book-series-current" aria-current="true"><span>YOU ARE HERE</span><strong>${escapeHTML(item.title || "Untitled book")}</strong></span>${bookSeriesNeighbor(next, "next", nextEmpty)}</div>${needsOrder ? `<p class="book-series-order-help">Some books in this series are missing a reliable position. Mark a list as a series reading order and arrange its books there.</p>` : ""}</section>`;
      }).join("");
    }

    function bookProgressMarkup(item) {
      const progress = progressForItem(item);
      const parts = partsOf(item);
      const total = Number(progress?.duration) || (parts
        ? parts.reduce((sum, part) => sum + (Number(part.durationSeconds) || 0), 0)
        : Number(item.durationSeconds) || 0);
      const heard = Number(progress?.seconds) || 0;
      const position = total > 0 ? Math.min(heard, total) : heard;
      const percent = total > 0 ? Math.min(100, Math.max(0, position / total * 100)).toFixed(1) : "0.0";
      const finished = isWatched(progress, item);
      const state = finished ? "Finished" : heard > 5 ? "In progress" : "Not started";
      const left = heard > 5 ? `${formatTime(position)} listened` : "No listening progress yet";
      const right = total > 0 ? `of ${formatTime(total)}` : "Total length unavailable";
      const updated = progress?.updatedAt ? new Date(progress.updatedAt) : null;
      const updatedLabel = updated && !Number.isNaN(updated.getTime())
        ? `Last listened ${updated.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`
        : "Progress syncs with your account";
      return `<section id="bookDetailProgress" class="book-detail-progress" aria-label="Your listening progress">
        <div class="book-detail-progress-head"><span>Your progress</span><strong>${escapeHTML(state)}${total > 0 ? ` · ${percent}%` : ""}</strong></div>
        <div class="book-detail-progress-track" role="progressbar" aria-label="Book progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><span style="width:${percent}%"></span></div>
        <p class="book-detail-progress-note"><span>${escapeHTML(left)}</span><span>${escapeHTML(right)}</span></p>
        <p class="book-detail-progress-note"><span>${escapeHTML(updatedLabel)}</span><span>${parts ? `${parts.length} parts` : ""}</span></p>
      </section>`;
    }

    function bookPlaybackState(item) {
      const progress = progressForItem(item);
      const parts = partsOf(item);
      const active = nowPlayingItem?.id === item.id;
      const media = active ? npMedia() : null;
      const playing = !!(media && !media.paused && !media.ended);
      let partIndex = 0;
      let position = 0;
      if (parts) {
        partIndex = active && nowPlayingParts ? nowPlayingPartIndex : resumePartIndex(parts);
        const record = progressByID.get(parts[partIndex]?.id);
        position = Number(record?.seconds) || 0;
        if (active && nowPlayingParts && media && Number.isFinite(media.currentTime)) position = media.currentTime;
      } else {
        position = Number(progressByID.get(item.id)?.seconds) || 0;
        if (active && media && Number.isFinite(media.currentTime)) position = media.currentTime;
      }
      const note = parts && parts.length > 1
        ? `Part ${partIndex + 1} of ${parts.length}${position > 5 ? ` · ${formatTime(position)}` : ""}`
        : position > 5 ? `At ${formatTime(position)}` : "";
      const label = playing ? "Pause listening"
        : isWatched(progress, item) ? "Listen again"
          : Number(progress?.seconds) > 5 ? "Resume listening" : "Start listening";
      return { label, note, playing };
    }

    function renderBookProgress(item) {
      const host = $("#bookDetailProgress");
      if (host) host.outerHTML = bookProgressMarkup(item);
    }

    function updateBookDetailPlaybackButton() {
      const item = items.find(candidate => candidate.id === selectedBookID);
      const button = $("#bookDetailResume");
      if (!item || !button) return;
      const state = bookPlaybackState(item);
      button.textContent = state.label;
      button.setAttribute("aria-label", `${state.label}: ${item.title}`);
      const note = $("#bookDetailResumeNote");
      if (note) note.textContent = state.note;
    }

    function renderBookDetailByID(id) {
      const item = items.find(candidate => candidate.id === id && candidate.kind === "audiobook");
      if (item) renderBookDetail(item);
    }

    const bookConversionCache = new Map();
    const bookConversionRequests = new Map();
    const bookChapterPreviews = new Map();
    const bookToolMessages = new Map();
    const bookToolBusy = new Set();

    function audiobookSourceParts(item) { return partsOf(item) || (item.bookGroupID && bookGroupByID.get(item.bookGroupID)) || [item]; }
    function bookIsMP3(item) { return audiobookSourceParts(item).some(part => String(part.format).toLowerCase() === "mp3"); }
    function bookEditionASIN(item) {
      const source = String(item.metadataIDSource || "").toLowerCase();
      const value = String(item.metadataID || "").trim().toUpperCase();
      return /audible|asin/.test(source) && /^[A-Z0-9]{10}$/.test(value) ? value : "";
    }
    function safeBookSourceURL(value) {
      try { const url = new URL(value); return ["https:", "http:"].includes(url.protocol) ? url.href : ""; } catch { return ""; }
    }
    function distinctBookTags(item) {
      const seen = new Set();
      return [...(item.genres || []), ...(item.tags || [])].filter(value => {
        const key = String(value).trim().toLowerCase();
        if (!key || seen.has(key) || ["audiobook", "open-library", String(item.author || "").toLowerCase()].includes(key)) return false;
        seen.add(key); return true;
      }).slice(0, 12);
    }
    function bookChapterPanelMarkup(item) {
      const info = audiobookChapterCache.get(item.id);
      const parts = audiobookSourceParts(item);
      if (!info) return `<section class="book-content-panel book-chapter-panel"><h3>Chapters & track order</h3><p class="muted">Reading the chapter timeline…</p></section>`;
      const chapters = info.chapters || [];
      const imported = info.source === "reviewed-import";
      const source = safeBookSourceURL(info.sourceURL);
      const rows = chapters.map((chapter, index) => `<li><button type="button" data-action="play-book-chapter" data-id="${escapeHTML(item.id)}" data-seconds="${Number(chapter.startSeconds)}" aria-label="Play ${escapeHTML(chapter.title)} at ${escapeHTML(formatTime(chapter.startSeconds))}"><span class="book-chapter-index">${index + 1}</span><span class="book-chapter-name">${escapeHTML(chapter.title || `Chapter ${index + 1}`)}${parts.length > 1 ? `<small>Audio part ${Number(chapter.partIndex) || 1}</small>` : ""}</span><time>${escapeHTML(formatTime(chapter.startSeconds))}</time><span class="book-chapter-length">${escapeHTML(formatTime(chapter.endSeconds - chapter.startSeconds))}</span><span aria-hidden="true">▶</span></button></li>`).join("");
      let offset = 0;
      const tracks = parts.map((part, index) => {
        const start = offset; offset += Math.max(0, Number(part.durationSeconds) || 0);
        return `<li><button type="button" data-action="play-book-chapter" data-id="${escapeHTML(item.id)}" data-seconds="${start}"><span class="book-chapter-index">${index + 1}</span><span class="book-chapter-name">${escapeHTML(part.title || `Audio part ${index + 1}`)}</span><time>${escapeHTML(formatTime(start))}</time><span class="book-chapter-length">${escapeHTML(formatTime(part.durationSeconds || 0))}</span><span aria-hidden="true">▶</span></button></li>`;
      }).join("");
      return `<section class="book-content-panel book-chapter-panel" aria-labelledby="bookChaptersHeading"><div class="book-panel-heading"><div><p class="book-section-kicker">THE RECORDING</p><h3 id="bookChaptersHeading">${chapters.length ? "Chapter timeline" : "Audio track order"}</h3></div><span>${chapters.length || parts.length} ${chapters.length ? "chapters" : parts.length === 1 ? "track" : "tracks"}</span></div><p class="book-panel-note">${imported ? "Reviewed chapter timings · original files unchanged" : chapters.length ? "Chapter markers from your audio files · times measured across the whole book" : "No verified chapter markers available. These are file boundaries, not chapter breaks."}${source ? ` · <a href="${escapeHTML(source)}" target="_blank" rel="noopener noreferrer">Timing source ↗</a>` : ""}</p><div class="book-chapter-column-labels" aria-hidden="true"><span>CHAPTER / TRACK</span><span>START</span><span>LENGTH</span></div><ol class="book-chapter-list">${rows || tracks}</ol>${info.importWarning ? `<p class="book-tool-error" role="status">${escapeHTML(info.importWarning)}</p>` : ""}${info.error ? `<p role="status">Could not read embedded markers. <button type="button" data-action="retry-book-chapters" data-id="${escapeHTML(item.id)}">Retry</button></p>` : ""}</section>`;
    }
    function bookRelatedMarkup(item) {
      if (!item.author) return "";
      const related = items.filter(candidate => candidate.kind === "audiobook" && candidate.id !== item.id && !candidate.isPlaceholder && !isSameBook(candidate, item) && seriesTextKey(candidate.author) === seriesTextKey(item.author) && (!candidate.bookGroupID || Number(candidate.bookPartIndex) <= 1)).slice(0, 4);
      if (!related.length) return "";
      return `<section class="book-content-panel book-related"><div class="book-panel-heading"><div><p class="book-section-kicker">IN YOUR LIBRARY</p><h3>More by ${escapeHTML(item.author)}</h3></div><button type="button" data-action="browse-author-books" data-id="${escapeHTML(item.id)}">See all →</button></div><div class="book-related-grid">${related.map(book => `<button type="button" class="book-related-card" data-action="open-detail" data-id="${escapeHTML(book.id)}"><span class="book-related-cover">${book.posterURL ? `<img loading="lazy" data-cover-src="${escapeHTML(api(book.posterURL))}" alt="">` : `<span aria-hidden="true">${escapeHTML((book.title || "B").slice(0,1))}</span>`}</span><strong>${escapeHTML(book.title)}</strong><small>${escapeHTML(runtimeLabel(book))}</small></button>`).join("")}</div></section>`;
    }
    function conversionMarkup(item) {
      if (!bookIsMP3(item)) return `<p class="book-format-note">${escapeHTML(String(item.format || "audio").toUpperCase())} recording · ${audiobookSourceParts(item).length} ${audiobookSourceParts(item).length === 1 ? "file" : "files"}. Download the original audio below.</p>`;
      const state = bookConversionCache.get(item.id), job = state?.job;
      const ready = ["staged-for-review", "ready"].includes(job?.status);
      const busy = job && !["staged-for-review", "ready", "failed", "interrupted", "canceled"].includes(job.status);
      return `<section class="book-conversion"><div class="book-tool-label">MP3 RECORDING</div><h4>A single M4B for your audiobook</h4><p>Combine ordered MP3 files into an AAC audiobook with chapter markers. The original files stay in your library.</p>${!state ? `<p class="muted">Checking conversion availability…</p>` : `<p class="book-panel-note">${escapeHTML(state.reason || `${state.partCount || audiobookSourceParts(item).length} source files · AAC in M4B`)}</p>`}${state?.needsCoverApproval && !job ? `<label class="book-tool-check"><input id="bookConversionCover" type="checkbox"> I checked that this cover belongs to this recording. Embed it in the M4B.</label>` : ""}${busy ? `<p role="status">${escapeHTML(job.phase || (job.status === "queued" ? "Waiting in the conversion queue" : "Encoding and validating the recording"))}</p><p class="book-panel-note">You can leave this page; conversion continues on the server.</p>` : ready ? `<p class="book-tool-success">Ready for listening review. Originals retained.</p><audio controls preload="none" aria-label="Review converted audiobook" src="${escapeHTML(api(`/api/audiobooks/${encodeURIComponent(item.id)}/conversion/stream`))}"></audio><a class="book-tool-button" href="${escapeHTML(api(`/api/audiobooks/${encodeURIComponent(item.id)}/conversion/download`))}">Download converted M4B ↓</a>` : `<button type="button" class="book-tool-button" data-action="convert-book-m4b" data-id="${escapeHTML(item.id)}" ${!state?.eligible ? "disabled" : ""}>${job?.status === "failed" || job?.status === "interrupted" ? "Retry M4B conversion" : "Create M4B for review"}</button>`}${job?.error ? `<p class="book-tool-error">${escapeHTML(job.error)}</p>` : ""}<p class="book-panel-note">Conversion is a new encode; it cannot improve the source audio quality. File boundaries are used when named chapters are missing.</p></section>`;
    }
    function chapterPreviewMarkup(item) {
      const preview = bookChapterPreviews.get(item.id);
      if (!preview) return "";
      const compatible = preview.matchConfidence === "runtime-compatible-needs-edition-review";
      const source = safeBookSourceURL(preview.sourceURL);
      return `<section class="book-chapter-preview"><h4>${escapeHTML(preview.title || "Chapter lookup")}</h4><p>${escapeHTML((preview.authors || []).join(", "))}<br>Narrated by ${escapeHTML((preview.narrators || []).join(", ") || "not supplied")}</p><dl><div><dt>Listed runtime</dt><dd>${escapeHTML(formatTime(preview.runtimeSeconds))}</dd></div><div><dt>Your recording</dt><dd>${escapeHTML(formatTime(preview.localDurationSeconds))}</dd></div><div><dt>Difference</dt><dd>${escapeHTML(formatTime(Math.abs(preview.durationDifferenceSeconds || 0)))}</dd></div></dl><p class="${compatible ? "book-panel-note" : "book-tool-error"}">${compatible ? (preview.isAccurate === false ? "These timings are approximate. Verify the narrator, edition and boundaries before applying." : "Runtime is compatible. Verify the narrator and edition before applying.") : "Runtime does not match. These timings cannot be applied to this recording."}</p>${source ? `<a href="${escapeHTML(source)}" target="_blank" rel="noopener noreferrer">Open the edition source ↗</a>` : ""}<ol class="book-chapter-preview-list">${(preview.chapters || []).map(chapter => `<li><time>${escapeHTML(formatTime(chapter.startSeconds))}</time> ${escapeHTML(chapter.title)}</li>`).join("")}</ol><label class="book-tool-check"><input id="bookChapterEditionConfirmed" type="checkbox" ${!compatible ? "disabled" : ""}> I checked the title, narrator and edition against this recording.</label><button type="button" class="book-tool-button" data-action="apply-book-chapters" data-id="${escapeHTML(item.id)}" ${!compatible ? "disabled" : ""}>Apply reviewed timings</button></section>`;
    }
    function bookToolsMarkup(item) {
      const info = audiobookChapterCache.get(item.id);
      const query = encodeURIComponent([item.title, item.author, item.narrator, "audiobook chapters"].filter(Boolean).join(" "));
      return `<section class="book-content-panel book-tools" aria-labelledby="bookToolsHeading"><p class="book-section-kicker">YOUR AUDIO FILES</p><h3 id="bookToolsHeading">Recording tools</h3><div id="bookConversionPanel">${conversionMarkup(item)}</div><details class="book-chapter-tools"><summary>Find chapter timings</summary><p>Look up an Audible edition using its 10-character ASIN. We show the title, narrator and runtime before you apply anything.</p><a href="https://www.google.com/search?q=${query}" target="_blank" rel="noopener noreferrer">Find this audiobook’s edition ↗</a><label for="bookChapterASIN">Audible ASIN</label><input id="bookChapterASIN" type="text" value="${escapeHTML(bookEditionASIN(item))}" placeholder="e.g. B08G9PRS1K" maxlength="10" autocomplete="off" autocapitalize="characters"><label for="bookChapterRegion">Edition region</label><select id="bookChapterRegion">${["us","uk","au","ca","de","es","fr","in","it","jp"].map(region => `<option value="${region}">${region.toUpperCase()}</option>`).join("")}</select><button type="button" class="book-tool-button" data-action="lookup-book-chapters" data-id="${escapeHTML(item.id)}" >Look up chapter timings</button><p class="book-panel-note">Lookup sends this ASIN and region to Audnexus. It does not upload your audio or change your files.</p><div id="bookChapterPreview">${chapterPreviewMarkup(item)}</div></details>${info?.source === "reviewed-import" || info?.importWarning ? `<button type="button" data-action="reset-book-chapters" data-id="${escapeHTML(item.id)}">Use original chapter markers</button>` : ""}<p id="bookToolsStatus" class="book-tools-status" role="status" aria-live="polite">${escapeHTML(bookToolMessages.get(item.id) || "")}</p></section>`;
    }
    async function bookToolJSON(itemID, suffix, body, method = "POST") {
      const response = await fetch(api(`/api/audiobooks/${encodeURIComponent(itemID)}/${suffix}`), {method, headers:{"Content-Type":"application/json"}, ...(body ? {body:JSON.stringify(body)} : {})});
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(response.status === 403 ? "A library administrator must run this tool." : (typeof result.error === "string" ? result.error : result.error?.message) || result.message || `Request failed (${response.status})`);
      return result;
    }
    function bookToolsStatus(id, message) {
      bookToolMessages.set(id, message);
      if (selectedBookID === id) { const node = $("#bookToolsStatus"); if (node) node.textContent = message; }
    }
    function refreshBookChapterPanels(item) {
      if (selectedBookID !== item.id) return;
      const summary = $("#bookChapterSummary"), panel = $("#bookChapterPanel");
      if (summary) summary.innerHTML = bookChapterSupportMarkup(item);
      if (panel) panel.innerHTML = bookChapterPanelMarkup(item);
    }
    async function refreshBookConversion(item) {
      if (!bookIsMP3(item) || bookConversionRequests.has(item.id) || typeof fetch !== "function") return;
      const request = bookToolJSON(item.id, "conversion", null, "GET").then(state => {
        bookConversionCache.set(item.id, state);
        if (selectedBookID === item.id) { const panel = $("#bookConversionPanel"); if (panel) panel.innerHTML = conversionMarkup(item); }
        if (state.job && !["staged-for-review","ready","failed","interrupted","canceled"].includes(state.job.status)) {
          setTimeout(() => { if (selectedBookID === item.id) refreshBookConversion(item); }, 4000);
        }
      }).catch(error => { bookToolsStatus(item.id, error.message); }).finally(() => bookConversionRequests.delete(item.id));
      bookConversionRequests.set(item.id, request);
      return request;
    }
    async function runBookTool(action, id) {
      const item = items.find(book => book.id === id && book.kind === "audiobook");
      if (!item || bookToolBusy.has(id)) return;
      if (action === "apply-book-chapters" && !$("#bookChapterEditionConfirmed")?.checked) { bookToolsStatus(id, "Confirm the title, narrator and edition first."); return; }
      const asin = String($("#bookChapterASIN")?.value || "").trim().toUpperCase();
      const region = $("#bookChapterRegion")?.value || "us";
      const approveCatalogCover = $("#bookConversionCover")?.checked === true;
      if (action === "lookup-book-chapters" && !/^[A-Z0-9]{10}$/.test(asin)) { bookToolsStatus(id, "Enter a 10-character Audible ASIN from the edition’s product page."); return; }
      bookToolBusy.add(id);
      const button = document.querySelector(`[data-action="${action}"][data-id="${CSS.escape(id)}"]`);
      if (button) button.disabled = true;
      bookToolsStatus(id, action === "lookup-book-chapters" ? "Looking up this edition…" : "Saving…");
      try {
        if (action === "convert-book-m4b") {
          await bookToolJSON(id, "conversion", {approveCatalogCover});
          bookToolsStatus(id, "M4B conversion queued. Original MP3 files retained.");
          await refreshBookConversion(item);
        } else if (action === "lookup-book-chapters") {
          const preview = await bookToolJSON(id, "chapter-lookup", {asin,region});
          bookChapterPreviews.set(id, preview);
          if (selectedBookID === id) $("#bookChapterPreview").innerHTML = chapterPreviewMarkup(item);
          bookToolsStatus(id, "Compare this edition with your recording before applying timings.");
        } else {
          await bookToolJSON(id, "chapter-map", action === "reset-book-chapters" ? null : {...bookChapterPreviews.get(id), editionConfirmed:true}, action === "reset-book-chapters" ? "DELETE" : "POST");
          audiobookChapterCache.delete(id);
          bookChapterPreviews.delete(id);
          await fetchAudiobookChapterInfo(item);
          refreshBookChapterPanels(item);
          if (nowPlayingItem?.id === id) loadBookChapters(item);
          if (selectedBookID === id) $("#bookToolsPanel").innerHTML = bookToolsMarkup(item);
          bookToolsStatus(id, action === "reset-book-chapters" ? "Original chapter markers restored." : "Reviewed timings saved. Original audio files unchanged.");
        }
      } catch (error) { bookToolsStatus(id, error.message || "Could not complete this action."); }
      finally { bookToolBusy.delete(id); if (button?.isConnected) button.disabled = false; }
    }
    function playBookDetailChapter(id, seconds) {
      const item = items.find(book => book.id === id && book.kind === "audiobook");
      if (!item || !Number.isFinite(seconds) || seconds < 0) return;
      const parts = partsOf(item);
      if (!parts) { startPlayback(item, seconds, true); return; }
      let offset = 0;
      for (let index = 0; index < parts.length; index++) {
        const duration = Number(parts[index].durationSeconds) || 0;
        if (seconds < offset + duration || index === parts.length - 1) {
          startBookPlayback(item, parts, index, Math.max(0, seconds - offset));
          return;
        }
        offset += duration;
      }
    }

    function renderBookDetail(item) {
      const host = $("#bookDetailPage");
      if (!host || !item) return;
      const title = item.title || "Untitled audiobook";
      const poster = item.posterURL
        ? `<img src="${escapeHTML(api(item.posterURL))}" alt="Cover of ${escapeHTML(title)}" fetchpriority="high" decoding="async">`
        : `<span class="book-detail-cover-empty" aria-hidden="true">${escapeHTML(title.slice(0, 1).toUpperCase() || "B")}</span>`;
      const seriesContexts = resolveBookSeries(item);
      const primarySeries = seriesContexts[0] || null;
      const series = String(item.series || "").trim() || primarySeries?.name || "";
      const seriesFact = primarySeries?.ordered
        ? primarySeries.mode === "list"
          ? `Order ${primarySeries.position} of ${primarySeries.count}`
          : `Book ${primarySeries.position || primarySeries.index + 1} in series`
        : item.seriesNumber ? `Book ${item.seriesNumber} in series` : "";
      const facts = [
        item.year ? `<span class="book-detail-fact">${escapeHTML(String(item.year))}</span>` : "",
        runtimeLabel(item) ? `<span class="book-detail-fact">${escapeHTML(runtimeLabel(item))}</span>` : "",
        seriesFact ? `<span class="book-detail-fact">${escapeHTML(seriesFact)}</span>` : "",
        partsOf(item) ? `<span class="book-detail-fact">${partsOf(item).length} audio parts</span>` : "",
      ].filter(Boolean).join("");
      const seriesNavigation = bookSeriesNavigationHTML(item, seriesContexts);
      const seriesHTML = series ? seriesNavigation : `<details class="book-series-setup"><summary>Series & reading order</summary>${seriesNavigation}</details>`;
      const genres = distinctBookTags(item);
      const tags = [];
      const genreTags = genres.map(genre => `<span class="tag">${escapeHTML(genre)}</span>`).join("");
      const regularTags = tags.map(tag => `<span class="tag">${escapeHTML(tag)}</span>`).join("");
      const recordID = readingRecordID(item);
      const readingRecord = readingByID.get(recordID);
      const queued = readingState.queue.includes(recordID);
      const liked = !!readingRecord?.likedAt;
      const plan = playbackPlan(item);
      const playState = bookPlaybackState(item);


      host.innerHTML = `
        <div class="book-detail-nav"><button type="button" data-action="back-book-page" aria-label="Back to library">← Library</button><span>${escapeHTML(kindLabel(item.kind))}</span></div>
        <section class="book-detail-hero" aria-labelledby="bookDetailTitle">
          <div class="book-detail-cover">${poster}</div>
          <div class="book-detail-copy">
            <p class="book-detail-kicker">Your audiobook</p>
            <h2 id="bookDetailTitle">${escapeHTML(title)}</h2>
            ${item.subtitle && !/^(audiobook|audio book)$/i.test(item.subtitle) ? `<p class="book-detail-subtitle">${escapeHTML(item.subtitle)}</p>` : ""}
            ${item.author ? `<p class="book-detail-byline">By <button class="book-author-tag" type="button" data-action="browse-author-books" data-id="${escapeHTML(item.id)}" aria-label="See more books by ${escapeHTML(item.author)}">${escapeHTML(item.author)}</button></p>` : ""}
            ${facts ? `<div class="book-detail-facts" aria-label="Book details">${facts}</div>` : ""}
            <div class="book-detail-actions">
              ${plan ? `<button id="bookDetailResume" type="button" class="book-resume-button" data-action="play-item" data-id="${escapeHTML(item.id)}" aria-label="${escapeHTML(playState.label)}: ${escapeHTML(title)}">${escapeHTML(playState.label)}</button><span id="bookDetailResumeNote" class="muted">${escapeHTML(playState.note)}</span>` : `<a class="book-resume-button" href="${api("/stream/" + item.id)}" target="_blank" rel="noopener">Open in a player</a>`}
            </div>
            ${bookProgressMarkup(item)}
            <div id="bookChapterSummary">${bookChapterSupportMarkup(item)}</div>
            <div class="book-actions" aria-label="Book actions">
              <button type="button" data-action="toggle-reading-queue" data-id="${escapeHTML(recordID)}" aria-pressed="${queued}">${queued ? "✓ Bookmarked" : "+ Bookmark for later"}</button>
              <button type="button" data-action="toggle-book-like" data-id="${escapeHTML(recordID)}" aria-pressed="${liked}">${liked ? "♥ Liked" : "♡ Like"}</button>
              <button type="button" data-action="share-book" data-id="${escapeHTML(recordID)}">Share link</button>
              <span id="bookDetailShareStatus" class="book-detail-status" role="status" aria-live="polite"></span>
            </div>
          </div>
        </section>
        <div class="book-detail-body">
          <div class="book-detail-main">
            <section class="book-content-panel book-detail-description"><p class="book-section-kicker">THE STORY</p><h3>About this book</h3>${item.summary ? `<p class="summary">${escapeHTML(item.summary)}</p>` : `<p class="muted">A synopsis hasn’t been added to this edition yet.</p>`}${genreTags || regularTags ? `<div class="book-detail-tags" aria-label="Book tags">${genreTags}${regularTags}</div>` : ""}</section>
            ${seriesHTML}
            <div id="bookChapterPanel">${bookChapterPanelMarkup(item)}</div>
            ${bookRelatedMarkup(item)}
            ${readHistoryHTML(readingRecord) ? `<div class="book-detail-history">${readHistoryHTML(readingRecord)}</div>` : ""}
          </div>
          <aside class="book-detail-sidebar" aria-label="Recording information and tools">
            <section class="book-content-panel book-edition-panel"><p class="book-section-kicker">THIS EDITION</p><h3>Your recording</h3><dl class="book-edition-facts"><div><dt>Narrator</dt><dd>${escapeHTML(item.narrator || "Not recorded")}</dd></div><div><dt>Total listening time</dt><dd>${escapeHTML(runtimeLabel(item))}</dd></div><div><dt>Audio files</dt><dd>${audiobookSourceParts(item).length} · ${escapeHTML([...new Set(audiobookSourceParts(item).map(part => String(part.format || "audio").toUpperCase()))].join(" / "))}</dd></div>${item.edition ? `<div><dt>Edition</dt><dd>${escapeHTML(item.edition)}</dd></div>` : ""}${item.publicationYear || item.year ? `<div><dt>Publication year</dt><dd>${escapeHTML(String(item.publicationYear || item.year))}</dd></div>` : ""}</dl>${audiobookDownloadsMarkup(item)}</section>
            <div id="bookToolsPanel">${bookToolsMarkup(item)}</div>
          </aside>
        </div>
        `;
      document.title = `${title} · TM Sonder`;
      void refreshBookConversion(item);
    }

    function openBookPage(item) {
      if (!item || item.kind !== "audiobook") return;
      const url = new URL(location.href);
      if (url.searchParams.has("book")) {
        url.searchParams.delete("book");
        history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      }
      if (!location.hash) {
        history.replaceState(null, "", `${location.pathname}${location.search}#${activeTab}`);
      }
      bookPageReturnHash = location.hash || `#${activeTab}`;
      if ($("#detail")?.open) $("#detail").close();
      detailItemID = null;
      selectedBookID = item.id;
      render();
      syncHash(true);
      window.scrollTo({ top: 0 });
    }

    function closeBookPage() {
      if (!selectedBookID) return;
      const returnHash = bookPageReturnHash;
      bookPageReturnHash = "";
      if (returnHash && location.hash !== returnHash) {
        history.back();
        return;
      }
      selectedBookID = null;
      document.title = "TM Sonder";
      syncHash(false);
      render();
      window.scrollTo({ top: 0 });
    }

    function browseAuthorBooks(item) {
      if (!item?.author) return;
      const tab = item.kind === "ebook" ? "books" : "audiobooks";
      selectedBookID = null;
      bookPageReturnHash = "";
      detailItemID = null;
      selectedListID = null;
      openShow = null;
      openSeason = null;
      currentPage = 1;
      activeTab = tab;
      activeFacet = "authors";
      selectedFacetValues.clear();
      selectedFacetValues.add(String(item.author).trim().toLowerCase());
      facetQuery = "";
      chipsExpanded = false;
      genreCategory = null;
      const query = $("#q"); if (query) query.value = "";
      const watched = $("#watched"); if (watched) watched.value = "all";
      const coverFilter = $("#coverFilter"); if (coverFilter) coverFilter.value = "all";
      const facetSearch = $("#facetSearch"); if (facetSearch) facetSearch.value = "";
      for (const button of document.querySelectorAll("#tabs button[data-tab]")) {
        button.classList.toggle("active", button.dataset.tab === tab);
      }
      renderFacets();
      render();
      syncHash(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }

    function openDetail(id, keepVideo) {
      const item = items.find(i => i.id === id);
      if (!item) return;
      if (item.kind === "audiobook") {
        openBookPage(item);
        return;
      }
      detailItemID = id;
      if (activeTab === "movies" && libraryLayout === "rails" && !$("#movieCatalog")?.hidden) {
        openMovieDetail(id);
        return;
      }
      const dialog = $("#detail");
      dialog.classList.toggle("movie-dialog", item.kind === "movie");
      if (item.kind === "movie") {
        $("#detailTitle").textContent = "Movie details";
        requestMovieMetadata(item);
        $("#detailBody").innerHTML = movieDetailMarkup(item);
        if (!dialog.open) dialog.showModal();
        return;
      }
      const p = progressForItem(item);
      const plan = playbackPlan(item);
      const isCurrent = nowPlayingItem && nowPlayingItem.id === item.id;
      const media = npMedia();
      const playingNow = isCurrent && media && !media.paused;
      // For a book the resume position is the offset of the part to pick up in,
      // not the aggregate: "Resume at 6:12:04" is only meaningful within a file.
      const bookPartsForItem = partsOf(item);
      let resumeAt = p && p.seconds > 5 ? p.seconds : 0;
      let resumeLabel = "";
      if (bookPartsForItem) {
        const idx = resumePartIndex(bookPartsForItem);
        const rec = progressByID.get(bookPartsForItem[idx].id);
        resumeAt = (rec && rec.seconds) || 0;
        if (idx > 0) resumeLabel = `Resume at part ${idx + 1}`;
      }

      // Playback lives in the persistent controller so it survives closing
      // this modal; here we only show metadata and a transport button.
      const readableBook = item.kind === "ebook" && ["epub", "pdf"].includes(String(item.format || "").toLowerCase());
      const readerURL = api("/read/" + encodeURIComponent(item.id) + "?title=" + encodeURIComponent(item.title || "Book"));
      const playerHTML = readableBook
        ? `<div class="play-hint">Read fullscreen or in a movable panel. EPUB reading position and text size save on this device.</div>`
        : plan
        ? `<div class="play-hint">${plan.mode === "video" ? "Choose Fullscreen, Pop-out, Picture in picture, or Dock while watching. Set your default in Settings." : "Audio keeps playing while you browse."}</div>`
        : `<div class="not-playable"><strong>.${escapeHTML((item.format || "?").toUpperCase())}</strong> can't play here.
             <a href="${api("/stream/" + item.id)}" target="_blank" rel="noopener">Open in a native player</a>.</div>`;
      // A 147-file book has no meaningful "editions" list -- the files are its
      // parts, not alternate copies of it.
      const partsHTML = bookPartsForItem
        ? `<div class="detail-facets"><span class="detail-link">${bookPartsForItem.length} files · plays through in order</span></div>`
        : "";

      $("#detailTitle").textContent =
        item.showTitle && item.seasonNumber != null
          ? `${item.showTitle} — S${String(item.seasonNumber).padStart(2,"0")}E${String(item.episodeNumber ?? 0).padStart(2,"0")} · ${item.title}`
          : item.title;

      const tags = (item.tags || []).slice(0, 10).map(tg => `<span class="tag">${escapeHTML(tg)}</span>`).join("");
      const detailFacets = [];
      if (item.author) detailFacets.push(`<button type="button" class="detail-link" data-action="filter-facet" data-facet-key="authors" data-facet-value="${escapeHTML(item.author)}">Author: ${escapeHTML(item.author)}</button>`);
      if (item.narrator) detailFacets.push(`<button type="button" class="detail-link" data-action="filter-facet" data-facet-key="narrators" data-facet-value="${escapeHTML(item.narrator)}">Narrator: ${escapeHTML(item.narrator)}</button>`);
      if (item.series) detailFacets.push(`<button type="button" class="detail-link" data-action="filter-facet" data-facet-key="series" data-facet-value="${escapeHTML(item.series)}">Series: ${escapeHTML(item.series)}</button>`);
      for (const genre of (Array.isArray(item.genres) ? item.genres : []).slice(0, 8)) {
        if (genre) detailFacets.push(`<button type="button" class="detail-link" data-action="filter-facet" data-facet-key="genres" data-facet-value="${escapeHTML(genre)}">Genre: ${escapeHTML(genre)}</button>`);
      }
      const detailFacetHTML = detailFacets.length ? `<div class="detail-facets" aria-label="Related audiobook filters">${detailFacets.join("")}</div>` : "";
      const summaryBits = [item.summary, item.subtitle].filter(Boolean)
        .map(s => `<p class="summary">${escapeHTML(s)}</p>`).join("");
      const playLabel = playingNow ? "Pause"
        : resumeLabel || (resumeAt ? "Resume at " + formatTime(resumeAt) : "Play");
      const recordID = readingRecordID(item);
      const readingRecord = readingByID.get(recordID);
      const isQueued = readingState.queue.includes(recordID);
      const isLiked = !!readingRecord?.likedAt;
      const readingActions = ["audiobook", "ebook"].includes(item.kind)
        ? `<div class="book-actions" aria-label="Book actions"><button type="button" data-action="toggle-reading-queue" data-id="${escapeHTML(recordID)}" aria-pressed="${isQueued}">${isQueued ? "✓ Bookmarked" : "+ Bookmark for later"}</button><button type="button" data-action="toggle-book-like" data-id="${escapeHTML(recordID)}" aria-pressed="${isLiked}">${isLiked ? "♥ Liked" : "♡ Like"}</button><button type="button" data-action="share-book" data-id="${escapeHTML(recordID)}">Share link</button><span id="detailShareStatus" role="status" aria-live="polite"></span></div>`
        : "";
      const historyHTML = item.kind === "audiobook" ? readHistoryHTML(readingRecord) : "";

      $("#detailBody").innerHTML = `
        ${playerHTML}
        <div class="meta-line">${[kindLabel(item.kind), item.year || "", runtimeLabel(item),
          (item.probedHeight ? item.probedWidth + "×" + item.probedHeight : "")]
          .filter(Boolean).join(" • ")}</div>
        ${summaryBits}
        ${detailFacetHTML}
        ${partsHTML}
        ${readingActions}
        ${historyHTML}
        ${tags ? `<div class="tagrow">${tags}</div>` : ""}
        ${bookPartsForItem ? "" : editionsHTML(item)}
        <div class="actions">
          ${readableBook ? `<a class="primary" href="${escapeHTML(readerURL)}">Read in browser</a>` : ""}
          ${plan ? `<button class="primary" onclick="startPlaybackById('${escapeHTML(item.id)}')">${playLabel}</button>` : ""}
          <a href="${api("/stream/" + item.id)}" target="_blank" rel="noopener">Open stream URL</a>
        </div>`;

      const dlg = $("#detail");
      if (!dlg.open) dlg.showModal();
    }

    function closeDetail() {
      // Playback intentionally continues in the persistent controller.
      $("#detail").close();
      detailItemID = null;
      render(); // refresh progress badges/bars
    }
    $("#detail").addEventListener("click", e => { if (e.target === $("#detail")) closeDetail(); });
    document.addEventListener("keydown", e => { if (e.key === "Escape") closeDetail(); });

    // Search input is debounced; selects fire immediately.
    let searchDebounce = null;
    for (const [id, ev] of [["q","input"],["watched","change"],["sort","change"]]) {
      $(`#${id}`).addEventListener(ev, () => {
        if (ev === "input") {
          clearTimeout(searchDebounce);
          searchDebounce = setTimeout(() => { currentPage = 1; render(); }, 200);
        } else {
          currentPage = 1; render();
        }
      });
    }

    document.addEventListener("sonder:movie-prepared", event => {
      const detail = event.detail;
      if (!detail?.id) return;
      if (detail.status === "ready" && detail.playlistURL) preparedVideos.set(detail.id, detail.playlistURL);
      else preparedVideos.delete(detail.id);
    });
    void loadMovieContinuePreferences();
    restorePendingProgress();

    // ---------- Initial library load ----------
    // Every view hangs off this one request, so its failure modes get their
    // own states. A browser session that expired while the tab stayed open
    // used to parse the 401 JSON body as an empty catalog and show "No
    // matches"; now it offers a sign-in link, and a server or network failure
    // gets a Retry button instead of a dead end.
    function libraryLoadErrorHTML(status) {
      const authFailure = status === 401 || status === 403;
      if (authFailure && !window.Sonder.TOKEN) {
        const next = encodeURIComponent(location.pathname + location.search + location.hash);
        return `<div class="empty-state library-load-error" role="alert"><p>Your session has ended, or this library needs an account.</p><a class="button-like" href="/account/login?next=${next}">Sign in</a></div>`;
      }
      const detail = authFailure ? "The pairing token was not accepted."
        : status ? `The server answered with status ${status}.`
        : "The server could not be reached. Check that it is running and that you are on the same network.";
      return `<div class="empty-state library-load-error" role="alert"><p>Could not load the library. ${escapeHTML(detail)}</p><button type="button" data-action="retry-library-load">Try again</button></div>`;
    }

    function loadLibrary() {
      const grid = $("#grid");
      grid.setAttribute("aria-busy", "true");
      grid.innerHTML = `<div class="empty-state">Loading library…</div>`;
      return fetch(api("/api/library")).then(async response => {
        if (!response.ok) {
          const error = new Error(`Library request failed (${response.status})`);
          error.status = response.status;
          throw error;
        }
        const etag = response.headers.get("ETag") || "";
        return { etag, data: await response.json() };
      }).then(({ etag, data }) => {
        applyLibraryLayout(data.serverSettings?.libraryLayout || "rails");
        hideEmptyLibraries = data.serverSettings?.hideEmptyLibraries !== false;
        showAllLibraryTab = data.serverSettings?.showAllLibraryTab === true;
        applyTheme(data.theme?.preset || "earthy");
        items = data.items ?? [];
        replaceServerProgress(data.progress ?? []);
        if (!restoreCopyGroups(etag)) {
          rebuildCopyGroups();
          cacheCopyGroups(etag);
        }
        applyEmptyLibraryTabs();
        renderFacets();
        applyHash(); // restore tab/show/page from the URL on load
        const sharedBookID = new URLSearchParams(location.search).get("book");
        const sharedBook = sharedBookID && items.find(item => item.id === sharedBookID);
        if (sharedBook) {
          activeTab = sharedBook.kind === "ebook" ? "books" : sharedBook.kind === "audiobook" ? "audiobooks" : activeTab;
          for (const button of document.querySelectorAll("#tabs button[data-tab]")) {
            button.classList.toggle("active", button.dataset.tab === activeTab);
          }
        }
        render();
        if (sharedBook) openDetail(sharedBook.id);
        refreshLists().catch(() => { lists = []; });
        refreshReadingState().catch(() => { readingState = { queue: [], records: [] }; });
        if (activeTab === "optimize") {
          refreshOptimizationQueue();
          refreshAudiobookJobs();
        }
      }).catch(error => {
        console.warn("Library unavailable", error);
        // A retry can fail while a rails or detail view from an earlier
        // successful load is still on screen; those sections sit beside the
        // grid, so hide them or the message lands in a hidden element.
        for (const selector of ["#movieCatalog", "#railsRow", "#continueRow", "#bookDetailPage", "#listsPanel", "#bookmarksPanel", "#storagePanel", "#optimizationPage", "#seasonList", "#pager", "#backRow"]) {
          const section = $(selector);
          if (section) section.hidden = true;
        }
        document.body.classList.remove("book-detail-mode", "storage-mode", "optimize-mode");
        grid.hidden = false;
        grid.className = "";
        grid.innerHTML = libraryLoadErrorHTML(Number(error?.status) || 0);
      }).finally(() => grid.removeAttribute("aria-busy"));
    }
    loadLibrary();

    // ---------- Settings ----------
    let settingsData = null;
    let cacheStatusData = null;
    let networkStatusData = null;
    let networkExposureApplying = false;
    let inviteReferralCount = 0;
    const BRAND_INVITE_HOLD_MS = 650;
    const brandInviteButton = document.querySelector("#brandInviteShare");
    let brandInviteHoldTimer = null;
    let brandInviteSuppressClick = false;
    let brandInviteSuppressTimer = null;
    let brandInviteToastTimer = null;
    let bookmarkToastTimer = null;
    brandInviteButton.addEventListener("pointerdown", event => {
      if (event.button !== 0) return;
      clearTimeout(brandInviteHoldTimer);
      clearTimeout(brandInviteSuppressTimer);
      brandInviteSuppressClick = false;
      brandInviteHoldTimer = setTimeout(() => {
        brandInviteHoldTimer = null;
        brandInviteSuppressClick = true;
        void copyBrandInviteLink();
      }, BRAND_INVITE_HOLD_MS);
    });
    const finishBrandInvitePress = () => {
      clearTimeout(brandInviteHoldTimer);
      brandInviteHoldTimer = null;
      if (brandInviteSuppressClick) {
        clearTimeout(brandInviteSuppressTimer);
        brandInviteSuppressTimer = setTimeout(() => {
          brandInviteSuppressClick = false;
          brandInviteSuppressTimer = null;
        }, 1000);
      }
    };
    brandInviteButton.addEventListener("pointerup", finishBrandInvitePress);
    brandInviteButton.addEventListener("pointercancel", finishBrandInvitePress);
    brandInviteButton.addEventListener("contextmenu", event => event.preventDefault());
    brandInviteButton.addEventListener("click", () => {
      if (brandInviteSuppressClick) {
        brandInviteSuppressClick = false;
        clearTimeout(brandInviteSuppressTimer);
        brandInviteSuppressTimer = null;
        return;
      }
      void copyBrandInviteLink();
    });
    document.querySelector("#settingsBtn").addEventListener("click", openSettings);
    if (new URLSearchParams(location.search).get("settings") === "1") openSettings();
    const profileButton = document.querySelector("#profileBtn");
    const profileMenu = document.querySelector("#profileMenu");
    profileButton.addEventListener("click", () => {
      if (profileMenu.open) {
        profileMenu.close();
        return;
      }
      profileMenu.show();
      const rect = profileButton.getBoundingClientRect();
      const left = Math.max(12, Math.min(rect.right - profileMenu.offsetWidth, window.innerWidth - profileMenu.offsetWidth - 12));
      const top = Math.max(12, Math.min(rect.bottom + 8, window.innerHeight - profileMenu.offsetHeight - 12));
      profileMenu.style.left = `${left}px`;
      profileMenu.style.top = `${top}px`;
      profileButton.setAttribute("aria-expanded", "true");
    });
    profileMenu.addEventListener("close", () => profileButton.setAttribute("aria-expanded", "false"));
    document.addEventListener("pointerdown", event => {
      if (profileMenu.open && !profileMenu.contains(event.target) && !profileButton.contains(event.target)) profileMenu.close();
    });
    document.querySelector("#profileBookmarksBtn").addEventListener("click", () => {
      profileMenu.close();
      selectBookmarksPage();
    });
    document.querySelector("#profilePeopleBtn").addEventListener("click", () => {
      profileMenu.close();
      openPeopleDialog();
    });
    document.querySelector("#shareBookmarksToggle").addEventListener("change", event => updatePeopleSharing("shareBookmarks", event.target.checked));
    document.querySelector("#shareProgressToggle").addEventListener("change", event => updatePeopleSharing("shareProgress", event.target.checked));
    document.querySelector("#sharePublicQueueToggle").addEventListener("change", event => updatePublicQueueSharing(event.target.checked));
    document.querySelector("#copyPublicQueueLink").addEventListener("click", async () => {
      const input = document.querySelector("#publicQueueLink");
      try { await navigator.clipboard.writeText(input.value); document.querySelector("#peopleSharingStatus").textContent = "Public link copied."; }
      catch { input.select(); document.execCommand("copy"); document.querySelector("#peopleSharingStatus").textContent = "Public link copied."; }
    });
    loadProfileInfo();
    document.querySelector("#bookmarksSort").value = bookmarksSort;
    on("#bookmarksSort", "change", event => {
      if (BOOKMARK_SORT_MODES.includes(event.target.value)) bookmarksSort = event.target.value;
      try { localStorage.setItem(BOOKMARK_SORT_KEY, bookmarksSort); } catch (_) { /* Sorting still works for this page view. */ }
      renderBookmarksPage();
    });
    document.querySelector("#applyNetworkExposureBtn").addEventListener("click", applyNetworkExposure);
    document.querySelector("#inviteHeaderBtn").addEventListener("click", openInviteDialog);
    document.querySelector("#copyInviteLink").addEventListener("click", () => copyInviteLink("#inviteLink", "#inviteStatus"));
    document.querySelector("#headerCopyInvite").addEventListener("click", () => copyInviteLink("#headerInviteLink", "#headerInviteStatus"));
    on("#networkMode", "change", event => {
      if (event.target.value !== "interface") document.querySelector("#networkInterface").value = "";
    });
    on("#themeSel", "change", event => applyTheme(event.target.value));
    on("#playerTimeStyleSel", "change", event => setPlayerTimeReadoutStyle(event.target.value));
    on("#chapterNumeralsSel", "change", event => setPlayerChapterNumerals(event.target.value));
    on("#libraryLayoutSel", "change", event => {
      applyLibraryLayout(event.target.value);
      render();
    });
    on("#hideEmptyLibraries", "change", event => {
      hideEmptyLibraries = event.target.checked;
      applyEmptyLibraryTabs();
      render();
    });
    on("#showAllLibraryTab", "change", event => {
      showAllLibraryTab = event.target.checked;
      applyEmptyLibraryTabs();
      render();
      syncHash(false);
    });
    on("#dataImportBtn", "click", () => $("#dataImportFile")?.click());
    on("#dataImportFile", "change", async e => {
      const file = e.target.files?.[0];
      const status = $("#dataPortabilityStatus");
      if (!file) return;
      if (!confirm("Import this Sonder data bundle and replace the current catalog data? Media files will not be changed and no scan will start.")) {
        e.target.value = "";
        return;
      }
      status.textContent = "Importing…";
      try {
        const response = await fetch(api("/api/data/import"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: await file.text(),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "Import failed");
        await refreshLibrary();
        await refreshLists();
        status.textContent = `Imported ${Number(result.imported?.items || 0).toLocaleString()} items · no scan started`;
      } catch (error) {
        status.textContent = error.message || "Import failed";
      } finally {
        e.target.value = "";
      }
    });
    document.querySelector("#addLibDetails").addEventListener("toggle", e => {
      if (e.target.open) browseTo("");
    });

    function openSettings() {
      const dlg = document.querySelector("#settingsDlg");
      dlg.showModal();
      loadSettings();
      loadNetworkExposure().then(loadInviteInfo);
    }

    function openInviteDialog() {
      document.querySelector("#inviteDlg").showModal();
      loadInviteInfo();
    }

    function openPeopleDialog() {
      document.querySelector("#peopleDlg").showModal();
      loadPeople();
    }

    async function loadProfileInfo() {
      const name = document.querySelector("#profileName");
      const signIn = document.querySelector("#profileSignInLink");
      const peopleButton = document.querySelector("#profilePeopleBtn");
      const googleLink = document.querySelector("#profileGoogleLink");
      const googleStatus = document.querySelector("#profileGoogleStatus");
      try {
        const response = await fetch(api("/api/auth/session"), { cache: "no-store" });
        const session = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(session.error || "Profile unavailable");
        const username = typeof session.username === "string" ? session.username.trim() : "";
        name.textContent = username || "Library profile";
        profileButton.setAttribute("aria-label", username ? `Profile: ${username}` : "Profile");
        profileButton.title = username ? `Profile: ${username}` : "Profile";
        signIn.hidden = !!username;
        peopleButton.hidden = !username;
        googleLink.hidden = !username || !!session.googleLinked;
        googleStatus.hidden = !username || !session.googleLinked;
      } catch (_) {
        name.textContent = "Library profile";
        profileButton.setAttribute("aria-label", "Profile");
        profileButton.title = "Profile";
        signIn.hidden = false;
        peopleButton.hidden = true;
        googleLink.hidden = true;
        googleStatus.hidden = true;
      }
      refreshProfileBookmarkCount();
    }

    function peopleDate(value) {
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? "date unavailable" : date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
    }

    function peopleDuration(value) {
      const seconds = Math.max(0, Number(value) || 0);
      const hours = Math.floor(seconds / 3600);
      const minutes = Math.floor((seconds % 3600) / 60);
      return hours ? `${hours}h ${minutes}m` : `${minutes}m`;
    }

    function renderSharedBooks(person) {
      if (!person.shareBookmarks) return `<p class="people-empty">${escapeHTML(person.username)} keeps bookmarks private.</p>`;
      const bookmarks = Array.isArray(person.bookmarks) ? person.bookmarks : [];
      if (!bookmarks.length) return `<p class="people-empty">No shared bookmarks yet.</p>`;
      return `<ul class="people-activity-list">${bookmarks.map(book => {
        const meta = [book.author, book.queuedAt ? `saved ${peopleDate(book.queuedAt)}` : ""].filter(Boolean).join(" · ");
        return `<li><button type="button" data-action="open-detail" data-id="${escapeHTML(book.itemID)}">${escapeHTML(book.title || "Untitled book")}</button><span class="people-activity-meta">${escapeHTML(meta || String(book.kind || "book"))}</span></li>`;
      }).join("")}</ul>`;
    }

    function renderSharedProgress(person) {
      if (!person.shareProgress) return `<p class="people-empty">${escapeHTML(person.username)} keeps progress private.</p>`;
      const progress = Array.isArray(person.progress) ? [...person.progress] : [];
      progress.sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
      const visible = progress.slice(0, 50);
      if (!visible.length) return `<p class="people-empty">No playback progress yet.</p>`;
      return `<ul class="people-activity-list">${visible.map(record => {
        const percent = Number(record.duration) > 0 ? ` · ${formatProgressPercent(Number(record.seconds) / Number(record.duration) * 100)}%` : "";
        const meta = `${peopleDuration(record.seconds)}${percent}`;
        return `<li><button type="button" data-action="open-detail" data-id="${escapeHTML(record.itemID)}">${escapeHTML(record.title || "Untitled media")}</button><span class="people-activity-meta">${escapeHTML(meta)}</span></li>`;
      }).join("")}</ul>${progress.length > visible.length ? `<p class="people-activity-meta">Showing 50 most recently updated items.</p>` : ""}`;
    }

    async function loadPeople() {
      const content = document.querySelector("#peopleContent");
      const status = document.querySelector("#peopleSharingStatus");
      content.innerHTML = `<p class="people-empty">Loading connected accounts…</p>`;
      try {
        const response = await fetch(api("/api/people"), { cache: "no-store" });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || "Could not load connected accounts");
        const profile = payload.profile || {};
        document.querySelector("#shareBookmarksToggle").checked = profile.shareBookmarks !== false;
        document.querySelector("#shareProgressToggle").checked = profile.shareProgress !== false;
        const publicQueueResponse = await fetch(api("/api/people/public-queue"), { cache: "no-store" });
        const publicQueue = publicQueueResponse.ok ? await publicQueueResponse.json() : { enabled: false };
        document.querySelector("#sharePublicQueueToggle").checked = publicQueue.enabled === true;
        document.querySelector("#publicQueueLinkRow").hidden = !publicQueue.enabled;
        document.querySelector("#publicQueueLink").value = publicQueue.url ? new URL(publicQueue.url, window.location.origin).toString() : "";
        const people = Array.isArray(payload.people) ? payload.people : [];
        document.querySelector("#profilePeopleCount").textContent = String(people.length);
        if (!people.length) {
          content.innerHTML = `<p class="people-empty">No one has joined through your invite links yet. When someone signs up with your link, you’ll see each other here.</p>`;
          return;
        }
        content.innerHTML = people.map(person => {
          const relation = person.relationship === "invited by" ? "Invited you" : "You invited them";
          const joined = peopleDate(person.createdAt);
          return `<article class="people-person"><div class="people-person-head"><strong>${escapeHTML(person.username)}</strong><span>${escapeHTML(relation)} · Joined ${escapeHTML(joined)}</span></div><div class="people-person-content"><section><h4>Bookmarks</h4>${renderSharedBooks(person)}</section><section><h4>Playback progress</h4>${renderSharedProgress(person)}</section></div></article>`;
        }).join("");
      } catch (error) {
        content.innerHTML = `<p class="people-empty">${escapeHTML(error.message || "Could not load connected accounts")}</p>`;
      }
      if (!status.dataset.saving) status.textContent = "";
    }

    async function updatePublicQueueSharing(enabled) {
      const status = document.querySelector("#peopleSharingStatus");
      const toggle = document.querySelector("#sharePublicQueueToggle");
      toggle.disabled = true;
      status.textContent = enabled ? "Creating your public link…" : "Revoking your public link…";
      try {
        const response = await fetch(api("/api/people/public-queue"), {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ enabled }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "Could not update public queue sharing");
        toggle.checked = result.enabled === true;
        document.querySelector("#publicQueueLinkRow").hidden = !result.enabled;
        document.querySelector("#publicQueueLink").value = result.url ? new URL(result.url, window.location.origin).toString() : "";
        status.textContent = result.enabled ? "Public reading link is ready." : "Public link revoked.";
      } catch (error) {
        toggle.checked = !enabled;
        status.textContent = error.message || "Could not update public queue sharing";
      } finally { toggle.disabled = false; }
    }

    async function updatePeopleSharing(field, value) {
      const status = document.querySelector("#peopleSharingStatus");
      status.textContent = "Saving…";
      status.dataset.saving = "true";
      document.querySelector("#shareBookmarksToggle").disabled = true;
      document.querySelector("#shareProgressToggle").disabled = true;
      try {
        const response = await fetch(api("/api/people/sharing"), {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ [field]: value }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "Could not save sharing settings");
        status.textContent = "Sharing settings saved.";
        await loadPeople();
      } catch (error) {
        status.textContent = error.message || "Could not save sharing settings";
        await loadPeople();
      } finally {
        delete status.dataset.saving;
        document.querySelector("#shareBookmarksToggle").disabled = false;
        document.querySelector("#shareProgressToggle").disabled = false;
      }
    }

    async function loadInviteInfo() {
      const inputs = [document.querySelector("#inviteLink"), document.querySelector("#headerInviteLink")];
      const statuses = [document.querySelector("#inviteStatus"), document.querySelector("#headerInviteStatus")];
      statuses.forEach(status => { status.textContent = "Loading your invite link…"; });
      try {
        const sessionResponse = await fetch(api("/api/auth/session"), { cache: "no-store" });
        const session = await sessionResponse.json().catch(() => ({}));
        if (!sessionResponse.ok || !session.authenticated || !session.username) {
          throw new Error("Sign in to view your invite link.");
        }
        const response = await fetch(api("/api/auth/invite"), { cache: "no-store" });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || "Could not load invite link");
        if (!networkStatusData) {
          try {
            const networkResponse = await fetch(api("/api/network/status"), { cache: "no-store" });
            const networkPayload = await networkResponse.json();
            if (networkResponse.ok) networkStatusData = networkPayload.status;
          } catch { /* invite links can still use the current browser origin */ }
        }
        let inviteOrigin = window.location.origin;
        const currentURL = new URL(window.location.href);
        const selectedIPv4 = networkStatusData?.state?.selectedIPv4;
        if (["localhost", "127.0.0.1", "::1"].includes(currentURL.hostname) && selectedIPv4) {
          currentURL.hostname = selectedIPv4;
          inviteOrigin = currentURL.origin;
        }
        const caddy = networkStatusData?.caddy;
        if (caddy?.enabled && caddy.domain) {
          const publicURL = caddy.domain.includes("://") ? caddy.domain : `https://${caddy.domain}`;
          try { inviteOrigin = new URL(publicURL).origin; } catch { /* use the current browser origin */ }
        }
        const inviteURL = new URL("/account/signup", inviteOrigin);
        inviteURL.searchParams.set("ref", payload.inviteCode);
        inputs.forEach(input => { input.value = inviteURL.toString(); });
        inviteReferralCount = Number(payload.referralCount) || 0;
        const countMessage = `${inviteReferralCount.toLocaleString()} ${inviteReferralCount === 1 ? "account has" : "accounts have"} joined with your link.`;
        statuses.forEach(status => { status.textContent = countMessage; });
        document.querySelector("#inviteHeaderBtn").hidden = false;
      } catch (error) {
        inputs.forEach(input => { input.value = ""; });
        statuses.forEach(status => { status.textContent = error.message || "Could not load invite link"; });
        document.querySelector("#inviteHeaderBtn").hidden = true;
      }
    }

    function showBrandInviteToast(message) {
      const toast = document.querySelector("#brandInviteToast");
      toast.textContent = message;
      toast.hidden = false;
      clearTimeout(brandInviteToastTimer);
      brandInviteToastTimer = setTimeout(() => {
        toast.hidden = true;
        brandInviteToastTimer = null;
      }, 3000);
    }

    function showBookmarkToast(message) {
      const toast = document.querySelector("#bookmarkToast");
      if (!toast) return;
      toast.textContent = message;
      toast.hidden = false;
      clearTimeout(bookmarkToastTimer);
      bookmarkToastTimer = setTimeout(() => {
        toast.hidden = true;
        bookmarkToastTimer = null;
      }, 3000);
    }

    async function writeTextToClipboard(value) {
      let clipboardError = null;
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(value);
          return;
        } catch (error) {
          clipboardError = error;
        }
      }

      const textarea = document.createElement("textarea");
      textarea.value = value;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.top = "-1000px";
      textarea.style.opacity = "0";
      const previousFocus = document.activeElement;
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      let copied = false;
      try {
        copied = typeof document.execCommand === "function" && document.execCommand("copy");
      } finally {
        textarea.remove();
        previousFocus?.focus?.();
      }
      if (!copied) throw clipboardError || new Error("Clipboard access is unavailable");
    }

    async function copyBrandInviteLink() {
      showBrandInviteToast("Preparing your personal invite link…");
      let inviteLink = document.querySelector("#headerInviteLink").value || document.querySelector("#inviteLink").value;
      if (!inviteLink) {
        await loadInviteInfo();
        inviteLink = document.querySelector("#headerInviteLink").value || document.querySelector("#inviteLink").value;
      }
      if (!inviteLink) {
        const inviteStatus = document.querySelector("#headerInviteStatus").textContent;
        showBrandInviteToast(inviteStatus || "Sign in to copy your personal invite link.");
        return;
      }
      try {
        await writeTextToClipboard(inviteLink);
        showBrandInviteToast("Your personal invite link was copied.");
      } catch {
        showBrandInviteToast("Clipboard access was blocked. Open Invite people to copy your link.");
      }
    }

    async function copyInviteLink(inputSelector, statusSelector) {
      const input = document.querySelector(inputSelector);
      const status = document.querySelector(statusSelector);
      if (!input.value) {
        status.textContent = "Sign in to load your invite link.";
        return;
      }
      try {
        await writeTextToClipboard(input.value);
        status.textContent = `Copied invite link · ${inviteReferralCount.toLocaleString()} ${inviteReferralCount === 1 ? "account" : "accounts"} joined.`;
      } catch (error) {
        status.textContent = error.message || "Could not copy invite link. Select the link and copy it manually.";
      }
    }

    loadInviteInfo();

    async function loadSettings() {
      const status = document.querySelector("#settingsStatus");
      status.textContent = "Loading…";
      try {
        settingsData = await (await fetch(api("/api/settings"))).json();
        await loadCacheStatus();
        applyLibraryLayout(settingsData.libraryLayout || "rails");
        hideEmptyLibraries = settingsData.hideEmptyLibraries !== false;
        showAllLibraryTab = settingsData.showAllLibraryTab === true;
        applyEmptyLibraryTabs();
        applyTheme(settingsData.themePreset || "earthy");
        pendingLibs = null; // fresh server state wins over stale edits
      } catch { settingsData = null; }
      renderSettings();
      status.textContent = "";
    }

    async function loadCacheStatus() {
      try {
        const response = await fetch(api("/api/cache/status"), { cache: "no-store" });
        cacheStatusData = response.ok ? await response.json() : null;
      } catch (_) {
        cacheStatusData = null;
      }
    }

    function renderSettings() {
      if (!settingsData) return;
      const rows = document.querySelector("#libRows");
      rows.innerHTML = (settingsData.libraries ?? []).map((l, idx) => `
        <div style="display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center;padding:8px 0;border-bottom:1px solid var(--line)">
          <div>
            <strong>${escapeHTML(l.name)}</strong>
            <span style="color:var(--muted)">· ${l.itemCount} items · ${escapeHTML(l.kind)}</span>
            <p style="margin:2px 0 0;font-size:12px">${escapeHTML(l.path)}</p>
          </div>
          <button onclick="removeLibraryRow(${idx})" aria-label="Remove ${escapeHTML(l.name)}">Remove</button>
        </div>`).join("") || `<p style="color:var(--muted)">No libraries configured.</p>`;

      document.querySelector("#allowLAN").checked = !!settingsData.allowLAN;
      document.querySelector("#themeSel").value = settingsData.themePreset || "earthy";
      document.querySelector("#libraryLayoutSel").value = settingsData.libraryLayout || "rails";
      document.querySelector("#audiobookLayoutSel").value = settingsData.audiobookLayout || "rails";
      document.querySelector("#playerTimeStyleSel").value = npTimeReadoutStyle;
      document.querySelector("#chapterNumeralsSel").value = npChapterNumerals;
      document.querySelector("#hideEmptyLibraries").checked = settingsData.hideEmptyLibraries !== false;
      document.querySelector("#showAllLibraryTab").checked = settingsData.showAllLibraryTab === true;
      const cache = settingsData.mediaCache || {};
      document.querySelector("#mediaCacheEnabled").checked = cache.enabled !== false;
      document.querySelector("#mediaCacheMaxGiB").value = (Number(cache.maxBytes || 0) / (1024 ** 3)).toFixed(2);
      document.querySelector("#mediaCacheMinFreeGiB").value = (Number(cache.minFreeBytes || 0) / (1024 ** 3)).toFixed(2);
      const cacheStatus = document.querySelector("#mediaCacheStatus");
      if (cacheStatus) {
        const live = cacheStatusData || {};
        const state = live.enabled === false ? "disabled" : "enabled";
        const cached = formatOptimizationBytes(live.cachedBytes || 0);
        const limit = formatOptimizationBytes(live.maxBytes || cache.maxBytes || 0);
        const free = formatOptimizationBytes(live.freeBytes || 0);
        cacheStatus.textContent = `Currently ${state} · ${cached} cached of ${limit} · ${free} free`;
      }
      document.querySelector("#mounts").innerHTML =
        (settingsData.suggestedMounts ?? []).map(m => `<option value="${escapeHTML(m)}">`).join("");

      const line = document.querySelector("#pairingLine");
      if (settingsData.pairingToken) {
        line.innerHTML = `Pairing token: <code id="tok" style="user-select:all">${settingsData.pairingToken}</code>`;
      } else if (settingsData.tokenConfigured) {
        line.innerHTML = `Pairing token is configured (visible only from this Mac).`;
      } else {
        line.textContent = "No pairing token (LAN access is open).";
      }
    }

    async function loadNetworkExposure() {
      const status = document.querySelector("#networkExposureStatus");
      status.textContent = "Checking listeners…";
      try {
        const response = await fetch(api("/api/network/status"), { cache: "no-store" });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Network status unavailable");
        networkStatusData = payload.status;
        renderNetworkExposure(networkStatusData);
      } catch (error) {
        status.textContent = error.message || "Network status unavailable";
      }
    }

    function renderNetworkExposure(status) {
      if (!status?.state) return;
      const mode = document.querySelector("#networkMode");
      const iface = document.querySelector("#networkInterface");
      const webPort = document.querySelector("#networkWebPort");
      const apiPort = document.querySelector("#networkAPIPort");
      const line = document.querySelector("#networkExposureStatus");
      const apply = document.querySelector("#applyNetworkExposureBtn");
      const interfaces = status.interfaces ?? [];
      const options = [`<option value="">Automatic for selected mode</option>`].concat(
        interfaces.filter(item => item.active).map(item =>
          `<option value="${escapeHTML(item.id)}">${escapeHTML(item.id)} · ${escapeHTML(item.ipv4)}</option>`)
      );
      iface.innerHTML = options.join("");
      mode.value = status.state.selectedMode || "loopback";
      iface.value = status.state.selectedInterface || "";
      webPort.value = status.state.webPort || "";
      apiPort.value = status.state.apiPort || "";
      const caddy = status.caddy?.enabled ? `Caddy ${status.caddy.listening ? "listening" : "down"}` : "Caddy off";
      line.textContent = networkExposureApplying || status.rebinding
        ? "Applying exposure… reconnecting listeners"
        : `Web ${status.state.webBindAddress}:${status.state.webPort} ${status.webHealthy ? "up" : "down"} · API 127.0.0.1:${status.state.apiPort} ${status.apiHealthy ? "ready" : "down"} · ${caddy}`;
      apply.disabled = networkExposureApplying || status.rebinding;
    }

    function exposureStatusURL(target) {
      const state = target?.state || target || {};
      const u = new URL("/api/network/status", window.location.href);
      let host = state.webBindAddress || state.selectedIPv4 || window.location.hostname;
      if (host === "0.0.0.0" || host === "::" || !host) host = window.location.hostname;
      u.hostname = host;
      if (state.webPort) u.port = String(state.webPort);
      if (Sonder.TOKEN) u.searchParams.set("token", Sonder.TOKEN);
      return u.toString();
    }

    function pollNetworkExposure(target, attempt = 0) {
      if (attempt > 120) {
        networkExposureApplying = false;
        document.querySelector("#networkExposureStatus").textContent = "Timed out waiting for listeners";
        loadNetworkExposure();
        return;
      }
      setTimeout(async () => {
        try {
          const response = await fetch(exposureStatusURL(target), { cache: "no-store" });
          const payload = await response.json();
          if (!response.ok) throw new Error(payload.error || "Network status unavailable");
          const status = payload.status;
          networkStatusData = status;
          renderNetworkExposure(status);
          const expected = target?.state || target || {};
          const settled = !status.rebinding && status.webHealthy && status.apiHealthy &&
            (!expected.webPort || status.state.webPort === expected.webPort) &&
            (!expected.apiPort || status.state.apiPort === expected.apiPort);
          if (!settled) return pollNetworkExposure(target, attempt + 1);
          networkExposureApplying = false;
          renderNetworkExposure(status);
          const currentPort = Number(window.location.port || (window.location.protocol === "https:" ? 443 : 80));
          if (expected.webPort && currentPort !== expected.webPort) {
            document.querySelector("#networkExposureStatus").textContent = `Live on port ${expected.webPort}; reopening…`;
            window.location.assign(exposureStatusURL(expected).replace("/api/network/status", "/"));
          } else {
            document.querySelector("#networkExposureStatus").textContent = "Exposure updated ✓";
          }
        } catch (_) {
          pollNetworkExposure(target, attempt + 1);
        }
      }, 500);
    }

    async function applyNetworkExposure() {
      const status = document.querySelector("#networkExposureStatus");
      const body = {
        mode: document.querySelector("#networkMode").value,
        interfaceID: document.querySelector("#networkInterface").value,
        webPort: Number(document.querySelector("#networkWebPort").value),
        apiPort: Number(document.querySelector("#networkAPIPort").value),
      };
      if (!Number.isInteger(body.webPort) || !Number.isInteger(body.apiPort) || body.webPort < 1 || body.webPort > 65535 || body.apiPort < 1 || body.apiPort > 65535) {
        status.textContent = "Ports must be between 1 and 65535";
        return;
      }
      if (body.webPort === body.apiPort) {
        status.textContent = "Web and API ports must be different";
        return;
      }
      networkExposureApplying = true;
      renderNetworkExposure(networkStatusData);
      status.textContent = "Validating exposure…";
      try {
        const response = await fetch(api("/api/network/exposure"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || "Exposure change rejected");
        status.textContent = "Applying exposure…";
        pollNetworkExposure(payload.target, 0);
      } catch (error) {
        networkExposureApplying = false;
        status.textContent = error.message || "Exposure change failed";
        renderNetworkExposure(networkStatusData);
      }
    }

    let pendingLibs = null;
    let browsedPath = "";
    function currentLibraries() {
      return pendingLibs ?? (settingsData?.libraries ?? []).map(l => ({
        id: l.id, name: l.name, path: l.path, kind: l.kind,
      }));
    }
    function addLibraryRow() {
      const name = document.querySelector("#newName").value.trim();
      const path = document.querySelector("#selectedPath").textContent.trim() ||
                   browsedPath;
      const kind = document.querySelector("#newKind").value;
      if (!path) return flashStatus("Pick a folder first");
      pendingLibs = currentLibraries().concat([{ id:"", name, path, kind }]);
      document.querySelector("#newName").value = "";
      document.querySelector("#selectedPath").textContent = "";
      browsedPath = "";
      applyPendingLibs();
      flashStatus("Library added — Save changes to scan it");
    }
    function removeLibraryRow(idx) {
      pendingLibs = currentLibraries().filter((_, i) => i !== idx);
      applyPendingLibs();
    }
    function applyPendingLibs() {
      const counts = new Map((settingsData?.libraries ?? []).map(l => [l.path, l.itemCount]));
      settingsData.libraries = currentLibraries().map(l => ({ ...l, itemCount: counts.get(l.path) ?? 0 }));
      renderSettings();
      pendingLibs = currentLibraries();
    }

    async function saveSettings() {
      const body = {};
      if (pendingLibs) body.libraries = currentLibraries().map(({ id, name, path, kind }) => ({ id, name, path, kind }));
      body.allowLAN = document.querySelector("#allowLAN").checked;
      body.themePreset = document.querySelector("#themeSel").value;
      body.libraryLayout = document.querySelector("#libraryLayoutSel").value;
      body.audiobookLayout = document.querySelector("#audiobookLayoutSel").value;
      body.hideEmptyLibraries = document.querySelector("#hideEmptyLibraries").checked;
      body.showAllLibraryTab = document.querySelector("#showAllLibraryTab").checked;
      const maxGiB = Number(document.querySelector("#mediaCacheMaxGiB").value);
      const minFreeGiB = Number(document.querySelector("#mediaCacheMinFreeGiB").value);
      if (!Number.isFinite(maxGiB) || maxGiB <= 0 || !Number.isFinite(minFreeGiB) || minFreeGiB < 0) {
        flashStatus("Cache limit must be greater than 0 and free-space reserve cannot be negative");
        return;
      }
      body.mediaCache = {
        enabled: document.querySelector("#mediaCacheEnabled").checked,
        maxBytes: Math.round(maxGiB * (1024 ** 3)),
        minFreeBytes: Math.round(minFreeGiB * (1024 ** 3)),
      };
      // Keep the older movie/TV keys synchronized with the shared browser
      // layout while the audiobook player keeps its own explicit preference.
      body.moviesLayout = body.libraryLayout === "classic" ? "grid" : "rails";
      body.tvLayout = body.moviesLayout;
      await putSettings(body);
      pendingLibs = null;
      // library table may have changed -> refresh catalog behind the dialog
      fetch(api("/api/library")).then(async response => {
        const etag = response.headers.get("ETag") || "";
        return { etag, data: await response.json() };
      }).then(({ etag, data }) => {
        items = data.items ?? [];
        replaceServerProgress(data.progress ?? []);
        storageData = null;
        if (!restoreCopyGroups(etag)) {
          rebuildCopyGroups();
          cacheCopyGroups(etag);
        }
        renderSettings();
        render();
      });
    }

    async function rescanNow() {
      const r = await fetch(api("/api/settings/rescan"), { method:"POST" });
      flashStatus(r.status === 202 ? "Rescan started…" : "Scan already running");
      if (r.status === 202) pollUntilScanned();
    }

    // Poll /api/status until the background job (scan or enrichment) finishes.
    function pollStatus(done, attempt = 0) {
      if (attempt > 300) return flashStatus("Still working — check back later");
      setTimeout(() => {
        fetch(api("/api/status")).then(r => r.json()).then(st => {
          if (st.scanning || st.enriching) return pollStatus(done, attempt + 1);
          done();
        }).catch(() => pollStatus(done, attempt + 1));
      }, 2000);
    }
    async function refreshLibrary() {
      const response = await fetch(api("/api/library"));
      const etag = response.headers.get("ETag") || "";
      const data = await response.json();
      items = data.items ?? [];
      hideEmptyLibraries = data.serverSettings?.hideEmptyLibraries !== false;
      showAllLibraryTab = data.serverSettings?.showAllLibraryTab === true;
      applyEmptyLibraryTabs();
      storageData = null;
      replaceServerProgress(data.progress ?? []);
      if (!restoreCopyGroups(etag)) {
        rebuildCopyGroups();
        cacheCopyGroups(etag);
      }
      render();
      refreshLibraryHealth();
    }

    async function refreshLibraryHealth() {
      const panel = document.querySelector("#libraryHealth");
      try {
        const response = await fetch(api("/api/library/health"));
        if (!response.ok) throw new Error("Audit unavailable");
        const report = await response.json();
        document.querySelector("#libraryHealthSummary").textContent =
          `Library consistency: ${report.issues.length} warnings · ${report.browsingGroupCount ?? report.showCount} show groups / ${report.representedFolders} represented folders (${report.showCount} parsed names)`;
        document.querySelector("#libraryHealthIssues").innerHTML = report.issues.slice(0,100).map(issue =>
          `<p><strong>${escapeHTML(issue.folder || "TV library")}</strong>: ${escapeHTML(issue.message)} ${escapeHTML(issue.shows.join(" · "))}</p>`).join("") +
          `<p>${report.unmappedItems} items could not be mapped to a show folder.${report.issues.length > 100 ? " Showing the first 100 warnings." : ""}</p>`;
        panel.hidden = false;
      } catch {
        panel.hidden = false;
        document.querySelector("#libraryHealthSummary").textContent = "Library consistency check unavailable";
      }
    }
    const scheduleIdle = (task, timeout = 1500) => {
      if (typeof requestIdleCallback === "function") requestIdleCallback(task, { timeout });
      else setTimeout(task, 0);
    };
    scheduleIdle(refreshLibraryHealth);

    const optimizationPanel = document.querySelector("#optimizationPage");
    let optimizationRefreshInFlight = false;
    let optimizationJobsRefreshInFlight = false;
    let optimizationQueuePostInFlight = false;
    let optimizationPollTimer = null;
    let optimizationCandidates = { audio: [], video: [], reviews: "" };
    let optimizationVisibleLimit = 40;
    let optimizationSearchTerm = "";
    const selectedOptimizationItems = new Set();
    const approvedOptimizationCovers = new Set();
    const optimizationBitrates = new Map();
    const queuedOptimizationIDs = new Set();
    optimizationPanel.addEventListener("click", event => {
      const button = event.target.closest("button");
      if (!button) return;
      if (button.id === "optimizationRefresh") {
        refreshOptimizationQueue(); refreshAudiobookJobs();
      } else if (button.id === "optimizationQueueSelected") {
        queueSelectedAudiobooks();
      } else if (button.id === "optimizationPause") {
        controlAudiobookQueue();
      } else if (button.matches("[data-optimization-show-more]")) {
        optimizationVisibleLimit += 40;
        renderOptimizationCards();
      } else if (button.matches("[data-optimization-prioritize]")) {
        prioritizeAudiobookJob(button.dataset.optimizationPrioritize);
      } else if (button.matches("[data-optimization-promote]")) {
        promoteAudiobookJob(button.dataset.optimizationPromote);
      } else if (button.matches("[data-optimization-cancel]")) {
        cancelAudiobookJob(button.dataset.optimizationCancel);
      } else if (button.matches("[data-optimization-retry]")) {
        retryAudiobookJob(button.dataset.optimizationRetry);
      } else if (button.matches("[data-optimization-review]")) {
        reviewAudiobookJob(button.dataset.optimizationReview, button.dataset.optimizationDecision);
      }
    });
    optimizationPanel.addEventListener("change", event => {
      const select = event.target.closest("[data-optimization-bitrate]");
      if (select) {
        optimizationBitrates.set(select.dataset.optimizationBitrate, Number(select.value));
        updateOptimizationEstimate(select);
      }
      if (event.target.matches("[data-optimization-select]")) {
        if (event.target.checked) selectedOptimizationItems.add(event.target.dataset.optimizationSelect);
        else selectedOptimizationItems.delete(event.target.dataset.optimizationSelect);
        syncOptimizationSelectionState();
      }
      if (event.target.matches("[data-optimization-cover]")) {
        if (event.target.checked) approvedOptimizationCovers.add(event.target.dataset.optimizationCover);
        else approvedOptimizationCovers.delete(event.target.dataset.optimizationCover);
      }
    });
    document.querySelector("#optimizationSearch").addEventListener("input", event => {
      optimizationSearchTerm = event.target.value.trim().toLowerCase();
      optimizationVisibleLimit = 40;
      renderOptimizationCards();
    });
    document.querySelector("#optimizationClearSearch").addEventListener("click", () => {
      const input = document.querySelector("#optimizationSearch");
      input.value = "";
      optimizationSearchTerm = "";
      optimizationVisibleLimit = 40;
      renderOptimizationCards();
      input.focus();
    });

    function syncOptimizationSelectionState() {
      const count = selectedOptimizationItems.size;
      document.querySelector("#optimizationSelectedCount").textContent = `${count} selected`;
      document.querySelector("#optimizationQueueSelected").disabled = selectedOptimizationItems.size === 0 || optimizationQueuePostInFlight;
    }

    function formatOptimizationBytes(value) {
      let bytes = Number(value) || 0;
      const units = ["B", "KiB", "MiB", "GiB", "TiB"];
      let unit = 0;
      while (bytes >= 1024 && unit < units.length - 1) {
        bytes /= 1024;
        unit++;
      }
      return `${bytes.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
    }

    function formatOptimizationDuration(seconds) {
      seconds = Math.max(0, Math.round(Number(seconds) || 0));
      const h = Math.floor(seconds / 3600);
      const m = Math.floor((seconds % 3600) / 60);
      return h ? `${h}h ${m}m` : `${m}m`;
    }

    function optimizationETA(job) {
      const progress = Number(job.progress) || 0;
      const started = Date.parse(job.startedAt || "");
      if (!started || progress < 1 || progress >= 100 || !["copying-source", "encoding", "validating", "copying-result"].includes(job.status)) return "";
      const elapsed = Math.max(1, (Date.now() - started) / 1000);
      const remaining = elapsed * (100 - progress) / progress;
      return ` · elapsed ${formatOptimizationDuration(elapsed)} · ETA ${formatOptimizationDuration(remaining)}`;
    }

    function renderOptimizationRunSummary(jobs) {
      const activeStatuses = ["copying-source", "encoding", "validating", "copying-result"];
      const completedStatuses = ["staged-for-review", "accepted", "needs-revision"];
      const attentionStatuses = ["failed", "interrupted"];
      const active = jobs.find(job => activeStatuses.includes(job.status));
      const queued = jobs.filter(job => job.status === "queued");
      const completed = jobs.filter(job => completedStatuses.includes(job.status));
      const attention = jobs.filter(job => attentionStatuses.includes(job.status));
      const title = document.querySelector("#optimizationRunTitle");
      const detail = document.querySelector("#optimizationRunDetail");
      const state = document.querySelector("#optimizationRunState");
      const progressWrap = document.querySelector("#optimizationRunProgress");
      const progressBar = document.querySelector("#optimizationRunProgressBar");
      const progressText = document.querySelector("#optimizationRunProgressText");
      const eta = document.querySelector("#optimizationRunETA");
      document.querySelector("#optimizationCompletedCount").textContent = completed.length.toLocaleString();
      document.querySelector("#optimizationActiveCount").textContent = active ? "1" : "0";
      document.querySelector("#optimizationQueuedCount").textContent = queued.length.toLocaleString();
      document.querySelector("#optimizationAttentionCount").textContent = attention.length.toLocaleString();
      if (active) {
        const progress = Math.max(0, Math.min(100, Number(active.progress) || 0));
        title.textContent = active.title;
        detail.textContent = `${active.phase || "Working"} · ${formatOptimizationBytes(active.currentBytes)} of ${formatOptimizationBytes(active.sourceBytes)} · book ${completed.length + 1} of ${jobs.length}`;
        state.textContent = active.status.replaceAll("-", " ");
        state.className = "optimization-state optimization-state-active";
        progressWrap.hidden = false;
        progressBar.value = progress;
        progressText.textContent = `${progress.toFixed(1)}% on this book`;
        const etaText = optimizationETA(active);
        eta.textContent = etaText ? etaText.replace(/^ · /, "") : "Calculating ETA…";
      } else if (queued.length) {
        title.textContent = "Waiting to start the next book";
        detail.textContent = `${queued.length.toLocaleString()} books are queued for sequential processing.`;
        state.textContent = "queued";
        state.className = "optimization-state";
        progressWrap.hidden = true;
        eta.textContent = "";
      } else if (completed.length) {
        title.textContent = "Run complete or paused";
        detail.textContent = `${completed.length.toLocaleString()} books have reached staged review.`;
        state.textContent = "idle";
        state.className = "optimization-state";
        progressWrap.hidden = true;
        eta.textContent = "";
      } else {
        title.textContent = "No conversion running";
        detail.textContent = "Queue a book to see its live progress here.";
        state.textContent = "idle";
        state.className = "optimization-state";
        progressWrap.hidden = true;
        eta.textContent = "";
      }
      const next = queued.slice(0, 5);
      document.querySelector("#optimizationNextJobs").innerHTML = next.length
        ? `<strong>Next in queue</strong><ol>${next.map(job => `<li>${escapeHTML(job.title)}</li>`).join("")}</ol>`
        : attention.length ? `<strong>Needs attention</strong><span>${attention.slice(0, 3).map(job => escapeHTML(job.title)).join(" · ")}</span>` : "";
    }

    function updateOptimizationEstimate(select) {
      const estimate = select.closest("article")?.querySelector("[data-optimization-estimate]");
      if (!estimate) return;
      const current = Number(estimate.dataset.currentBytes) || 0;
      const baseOutput = Number(estimate.dataset.baseOutputBytes) || 0;
      const baseRate = Number(estimate.dataset.baseRate) || 0;
      const rate = Number(select.value) || 0;
      const output = baseRate > 0 ? baseOutput * rate / baseRate : 0;
      const saved = Math.max(0, current - output);
      const percent = current > 0 ? saved * 100 / current : 0;
      estimate.textContent = `Rough bitrate-based estimate at ${rate} kb/s: save ${formatOptimizationBytes(saved)} (${percent.toFixed(1)}%) · full output will be staged for listening review`;
    }

    function renderOptimizationCards() {
      document.querySelector("#optimizationAudioCount").textContent = optimizationCandidates.audio.filter(card => !queuedOptimizationIDs.has(card.id)).length.toLocaleString();
      const matches = cards => cards.filter(card => !queuedOptimizationIDs.has(card.id) && (!optimizationSearchTerm || card.title.toLowerCase().includes(optimizationSearchTerm)));
      const renderList = (cards, kind) => {
        const filtered = matches(cards);
        const shown = filtered.slice(0, optimizationVisibleLimit);
        const more = filtered.length > shown.length
          ? `<button type="button" class="optimization-more" data-optimization-show-more="${kind}">Show 40 more · ${filtered.length - shown.length} remaining</button>` : "";
        const count = `<p class="optimization-result-count">Showing ${shown.length} of ${filtered.length.toLocaleString()}</p>`;
        return count + (shown.map(card => card.html).join("") || `<p class="optimization-empty">${optimizationSearchTerm ? "No recommendations match that title." : "No current recommendations."}</p>`) + more;
      };
      document.querySelector("#optimizationAudiobooks").innerHTML =
        `<p class="optimization-quality">${escapeHTML(optimizationCandidates.qualityNotice || "")}</p>` + renderList(optimizationCandidates.audio, "audio");
      document.querySelector("#optimizationVideoSamples").innerHTML = renderList(optimizationCandidates.video, "video");
      document.querySelector("#optimizationReviews").innerHTML = optimizationCandidates.reviews || `<p class="optimization-empty">No previous recommendations need review.</p>`;
      syncOptimizationSelectionState();
    }

    async function refreshOptimizationQueue() {
      const audioBody = document.querySelector("#optimizationAudiobooks");
      const videoBody = document.querySelector("#optimizationVideoSamples");
      const reviewBody = document.querySelector("#optimizationReviews");
      if (optimizationRefreshInFlight) return;
      optimizationRefreshInFlight = true;
      audioBody.setAttribute("aria-busy", "true");
      document.querySelector("#optimizationStatus").textContent = "Screening current catalog probes…";
      try {
        const response = await fetch(api("/api/optimization/queue"));
        if (!response.ok) throw new Error("Queue unavailable");
        const queue = await response.json();
        const jobs = (queue.jobs ?? []).map(job => {
          const estimate = job.estimatedSavingsBytes == null
            ? "Sample required; savings not estimated"
            : `<span data-optimization-estimate data-current-bytes="${Number(job.currentBytes)}" data-base-output-bytes="${Number(job.estimatedOutputBytes)}" data-base-rate="${Number(job.targetBitrateKbps)}">Rough bitrate-based estimate at ${Number(job.targetBitrateKbps)} kb/s: save ${formatOptimizationBytes(job.estimatedSavingsBytes)} (${Number(job.estimatedSavingsPct).toFixed(1)}%) · full output will be staged for listening review</span>`;
          const chosenRate = optimizationBitrates.get(job.id) || Number(job.targetBitrateKbps);
          const selection = job.family === "audiobook-opus"
            ? `<label class="optimization-select-label"><input type="checkbox" data-optimization-select="${escapeHTML(job.id)}"${selectedOptimizationItems.has(job.id) ? " checked" : ""}> Select</label>` +
              `<label>Opus trial bitrate <select data-optimization-bitrate="${escapeHTML(job.id)}">${(job.channels === 1 ? [24, 32, 40] : [48, 64]).map(rate => `<option value="${rate}"${rate === chosenRate ? " selected" : ""}>${rate} kb/s</option>`).join("")}</select></label>` +
              (!job.embeddedCoverPresent && job.catalogCoverAvailable
                ? `<label class="optimization-cover-approval"><input type="checkbox" data-optimization-cover="${escapeHTML(job.id)}"${approvedOptimizationCovers.has(job.id) ? " checked" : ""}> Use available catalog art as this output's cover</label>`
                : "")
            : "";
          const cover = job.family === "audiobook-opus"
            ? `<small>Embedded cover: ${job.embeddedCoverPresent ? "yes" : "no"} · catalog artwork: ${job.catalogCoverAvailable ? "available" : "not available"}</small><br>` : "";
          const html = `<article class="optimization-recommendation"><div class="optimization-rec-title"><strong>${escapeHTML(job.title)}</strong><span>${escapeHTML(job.sourceCodec)} → ${escapeHTML(job.targetCodec)}</span></div>` +
            `${formatOptimizationBytes(job.currentBytes)} · ${estimate}<br>` +
            `<p>${escapeHTML(job.reason)}</p>${cover}<small>${escapeHTML(job.playbackNote)}</small><div class="optimization-rec-controls">${selection}</div></article>`;
          return { id: job.id, family: job.family, title: job.title, html };
        });
        const reviews = (queue.reviews ?? []).map(review =>
          `<article class="optimization-recommendation"><strong>${escapeHTML(review.title)}</strong> · ${formatOptimizationBytes(review.currentBytes)}<p>${escapeHTML(review.reason)}</p></article>`
        ).join("");
        document.querySelector("#optimizationAudioCount").textContent = Number(queue.audioCandidates || 0).toLocaleString();
        document.querySelector("#optimizationVideoCount").textContent = Number(queue.videoSampleCandidates || 0).toLocaleString();
        document.querySelector("#optimizationReviewCount").textContent = Number(queue.reviewCount || 0).toLocaleString();
        document.querySelector("#optimizationSavings").textContent = formatOptimizationBytes(queue.estimatedAudioSavingsBytes);
        optimizationCandidates = {
          audio: jobs.filter(job => job.family === "audiobook-opus"),
          video: jobs.filter(job => job.family === "video-av1"),
          reviews,
          qualityNotice: queue.qualityNotice,
        };
        renderOptimizationCards();
        if (!optimizationPanel.hidden) document.querySelector("#optimizationStatus").textContent = "Analysis ready. Select audiobook trials, then start the queue.";
      } catch {
        for (const id of ["optimizationAudioCount", "optimizationVideoCount", "optimizationReviewCount", "optimizationSavings"])
          document.querySelector(`#${id}`).textContent = "—";
        audioBody.innerHTML = "<p role=\"alert\">Could not analyze the current catalog.</p>";
        videoBody.innerHTML = "<p>Video sample analysis unavailable.</p>";
        document.querySelector("#optimizationStatus").textContent = "Could not refresh recommendations.";
      } finally {
        audioBody.setAttribute("aria-busy", "false");
        optimizationRefreshInFlight = false;
      }
    }

    async function refreshAudiobookJobs() {
      if (optimizationPanel.hidden) return;
      if (optimizationJobsRefreshInFlight) return;
      optimizationJobsRefreshInFlight = true;
      const container = document.querySelector("#optimizationJobs");
      try {
        const response = await fetch(api("/api/optimization/audiobooks/jobs"));
        if (!response.ok) throw new Error("Job queue unavailable");
        const queue = await response.json();
        renderOptimizationRunSummary(queue.jobs ?? []);
        queuedOptimizationIDs.clear();
        for (const job of queue.jobs ?? []) {
          if (["queued", "copying-source", "encoding", "validating", "copying-result", "staged-for-review", "accepted", "needs-revision"].includes(job.status)) {
            queuedOptimizationIDs.add(job.itemID);
            selectedOptimizationItems.delete(job.itemID);
            approvedOptimizationCovers.delete(job.itemID);
          }
        }
        renderOptimizationCards();
        const pause = document.querySelector("#optimizationPause");
        const hasPendingJobs = (queue.jobs ?? []).some(job => ["queued", "copying-source", "encoding", "validating", "copying-result"].includes(job.status));
        pause.dataset.queueAction = queue.paused ? "resume" : "pause";
        pause.textContent = queue.paused ? "▶ Resume queue" : "Ⅱ Pause after this book";
        pause.disabled = !queue.paused && !hasPendingJobs;
        const jobs = queue.jobs ?? [];
        if (!jobs.length) {
          container.innerHTML = `<p class="optimization-empty">No audiobook jobs yet. Select trials above, then start the queue.</p>`;
        } else {
          container.innerHTML = jobs.map(job => {
            const cancellable = ["queued", "copying-source", "encoding", "validating", "copying-result"].includes(job.status);
            const retryable = ["failed", "interrupted", "canceled"].includes(job.status);
            const progress = Math.max(0, Math.min(100, Number(job.progress) || 0));
            const receipt = job.receipt ? `<p><strong>Verified reduction:</strong> ${formatOptimizationBytes(job.receipt.sourceBytes)} → ${formatOptimizationBytes(job.receipt.outputBytes)} · saved ${formatOptimizationBytes(job.receipt.savedBytes)} (${Number(job.receipt.savedPercent).toFixed(1)}%).<br>` +
              `SHA-256 checked on return · ${escapeHTML(job.receipt.validation.audioCodec)} in ${escapeHTML(job.receipt.validation.container)} · ${job.receipt.validation.chapterCount} chapters · cover, metadata and full decode verified.<br>` +
              `Cover: ${escapeHTML(job.receipt.coverSource)} · staged at <code>${escapeHTML(job.receipt.stagedRelativePath)}</code>.<br>` +
              `Listening/device review: ${escapeHTML(job.receipt.playbackReview)}.</p>` +
              `<audio controls preload="none" aria-label="Listen to staged Opus audiobook" src="${escapeHTML(api(`/api/optimization/audiobooks/jobs/${encodeURIComponent(job.id)}/stream`))}"></audio>` +
              (job.receipt.playbackReview === "pending human listening and target-device playback"
                ? `<div><button type="button" data-optimization-review="${escapeHTML(job.id)}" data-optimization-decision="accepted">Mark listening and playback passed</button>` +
                  `<button type="button" data-optimization-review="${escapeHTML(job.id)}" data-optimization-decision="needs-revision">Flag for revision</button></div>`
                : job.receipt.playbackReview?.startsWith("accepted")
                  ? `<div><button type="button" data-optimization-promote="${escapeHTML(job.id)}">Install Opus and remove original</button></div>` : "") : "";
            const poster = job.posterURL ? `<img class="optimization-job-poster" data-cover-src="${escapeHTML(api(job.posterURL))}" alt="" loading="lazy">` : `<div class="optimization-job-poster optimization-job-poster-empty" aria-hidden="true">A</div>`;
            return `<article class="optimization-job"><div class="optimization-job-heading">${poster}<div><strong>${escapeHTML(job.title)}</strong><span class="optimization-state">${escapeHTML(job.status)}</span></div></div>` +
              `Opus ${Number(job.bitrateKbps)} kb/s · attempt ${Number(job.attempt)} · ${escapeHTML(job.phase)} · ${progress.toFixed(0)}%${optimizationETA(job)}<progress max="100" value="${progress}"></progress>` +
              (job.error ? `<p role="alert">${escapeHTML(job.error)}</p>` : "") + receipt +
              (job.status === "queued" ? `<button type="button" data-optimization-prioritize="${escapeHTML(job.id)}">Run this next</button>` : "") +
              (cancellable ? `<button type="button" data-optimization-cancel="${escapeHTML(job.id)}">Cancel job</button>` : "") +
              (retryable ? `<button type="button" data-optimization-retry="${escapeHTML(job.id)}">Retry</button>` : "") +
              `</article>`;
          }).join("");
        }
        if (jobs.some(job => ["queued", "copying-source", "encoding", "validating", "copying-result"].includes(job.status))) {
          optimizationPollTimer = setTimeout(refreshAudiobookJobs, 2000);
        } else if (optimizationPollTimer) {
          clearTimeout(optimizationPollTimer); optimizationPollTimer = null;
        }
      } catch {
        container.innerHTML = `<p role="alert">The audiobook job queue is unavailable. Check that FFmpeg and FFprobe are installed.</p>`;
      } finally {
        optimizationJobsRefreshInFlight = false;
      }
    }

    async function queueSelectedAudiobooks() {
      const itemIDs = [...selectedOptimizationItems];
      const approvedCatalogCoverIDs = [...approvedOptimizationCovers].filter(id => selectedOptimizationItems.has(id));
      const bitrateKbps = Object.fromEntries(itemIDs.map(id => [id,
        optimizationBitrates.get(id) || Number(optimizationPanel.querySelector(`[data-optimization-bitrate="${CSS.escape(id)}"]`)?.value || 0),
      ]));
      if (!itemIDs.length) {
        document.querySelector("#optimizationStatus").textContent = "Select at least one audiobook recommendation first.";
        return;
      }
      if (optimizationQueuePostInFlight) return;
      optimizationQueuePostInFlight = true;
      const queueButton = document.querySelector("#optimizationQueueSelected");
      queueButton.disabled = true;
      document.querySelector("#optimizationStatus").textContent = "Adding selected audiobooks to the staged conversion queue…";
      try {
        const response = await fetch(api("/api/optimization/audiobooks/jobs"), {
          method: "POST", headers: {"Content-Type":"application/json"},
          body: JSON.stringify({ itemIDs, approvedCatalogCoverIDs, bitrateKbps }),
    });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not queue selected audiobooks");
        for (const id of itemIDs) selectedOptimizationItems.delete(id);
        for (const id of approvedCatalogCoverIDs) approvedOptimizationCovers.delete(id);
        syncOptimizationSelectionState();
        document.querySelector("#optimizationStatus").textContent = `${result.jobs.length} audiobook job(s) started in sequence. Original files remain untouched.`;
        await refreshAudiobookJobs();
      } catch (err) {
        document.querySelector("#optimizationStatus").textContent = err.message;
      } finally {
        optimizationQueuePostInFlight = false;
        syncOptimizationSelectionState();
      }
    }

    async function controlAudiobookQueue() {
      const button = document.querySelector("#optimizationPause");
      const resume = button.dataset.queueAction === "resume";
      const endpoint = resume ? "resume" : "pause";
      try {
        const response = await fetch(api(`/api/optimization/audiobooks/queue/${endpoint}`), { method: "POST" });
        if (!response.ok) throw new Error("Queue control failed");
        document.querySelector("#optimizationStatus").textContent = resume ? "Queue resumed." : "Queue will pause after the active book finishes.";
        await refreshAudiobookJobs();
      } catch (err) { document.querySelector("#optimizationStatus").textContent = err.message; }
    }

    async function cancelAudiobookJob(id) {
      try {
        const response = await fetch(api(`/api/optimization/audiobooks/jobs/${encodeURIComponent(id)}`), { method: "DELETE" });
        if (!response.ok) throw new Error("Could not cancel job");
        document.querySelector("#optimizationStatus").textContent = "Job canceled; partial local output was discarded.";
        refreshAudiobookJobs();
      } catch (err) { document.querySelector("#optimizationStatus").textContent = err.message; }
    }

    async function prioritizeAudiobookJob(id) {
      try {
        const response = await fetch(api(`/api/optimization/audiobooks/jobs/${encodeURIComponent(id)}/prioritize`), { method: "POST" });
        if (!response.ok) throw new Error("Could not prioritize job");
        document.querySelector("#optimizationStatus").textContent = "Job moved to the front of the queue.";
        refreshAudiobookJobs();
      } catch (err) { document.querySelector("#optimizationStatus").textContent = err.message; }
    }

    async function promoteAudiobookJob(id) {
      try {
        const response = await fetch(api(`/api/optimization/audiobooks/jobs/${encodeURIComponent(id)}/promote`), { method: "POST" });
        if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error(body.error || "Could not install optimized file"); }
        document.querySelector("#optimizationStatus").textContent = "Optimized Opus file installed; original removed.";
        refreshAudiobookJobs();
      } catch (err) { document.querySelector("#optimizationStatus").textContent = err.message; }
    }

    async function retryAudiobookJob(id) {
      try {
        const response = await fetch(api(`/api/optimization/audiobooks/jobs/${encodeURIComponent(id)}/retry`), { method: "POST" });
        if (!response.ok) throw new Error("Could not retry job");
        document.querySelector("#optimizationStatus").textContent = "Job queued for a clean retry.";
        refreshAudiobookJobs();
      } catch (err) { document.querySelector("#optimizationStatus").textContent = err.message; }
    }

    async function reviewAudiobookJob(id, decision) {
      const note = decision === "accepted" ? "Listened to staged output and checked playback on a target device." : "Listening or playback needs a different encoding decision.";
      try {
        const response = await fetch(api(`/api/optimization/audiobooks/jobs/${encodeURIComponent(id)}/review`), {
          method: "POST", headers: {"Content-Type":"application/json"},
          body: JSON.stringify({ decision, note }),
        });
        if (!response.ok) throw new Error("Could not record playback review");
        document.querySelector("#optimizationStatus").textContent = decision === "accepted" ? "Playback review recorded." : "Output flagged for revision; original remains unchanged.";
        refreshAudiobookJobs();
      } catch (err) { document.querySelector("#optimizationStatus").textContent = err.message; }
    }

    async function enrichNow() {
      const r = await fetch(api("/api/settings/enrich"), { method:"POST" });
      if (r.status !== 202) return flashStatus("Enrichment already running");
      flashStatus("Fetching posters & summaries…");
      pollStatus(() => {
        refreshLibrary().then(() => {
          renderSettings();
          flashStatus("Enrichment done ✓");
        });
      });
    }

    function pollUntilScanned() {
      pollStatus(() => {
        refreshLibrary().then(() => flashStatus("Scan complete ✓"));
      });
    }

    async function putSettings(body) {
      const status = document.querySelector("#settingsStatus");
      status.textContent = "Saving…";
      body.version = settingsData?.version;
      try {
        const r = await fetch(api("/api/settings"), {
          method:"PUT", headers:{"Content-Type":"application/json"},
          body: JSON.stringify(body),
        });
        if (r.status === 409) {
          status.textContent = "Settings changed elsewhere — reloading latest";
          await loadSettings();
          setTimeout(() => status.textContent = "", 3500);
          return false;
        }
        settingsData = await r.json();
        await loadCacheStatus();
        applyLibraryLayout(settingsData.libraryLayout || "rails");
        hideEmptyLibraries = settingsData.hideEmptyLibraries !== false;
        showAllLibraryTab = settingsData.showAllLibraryTab === true;
        applyEmptyLibraryTabs();
        applyTheme(settingsData.themePreset || "earthy");
        renderSettings();
        status.textContent = "Saved ✓";
        setTimeout(() => status.textContent = "", 2500);
        return true;
      } catch (e) {
        status.textContent = "Save failed";
        return false;
      }
    }

    function flashStatus(msg) {
      const el = document.querySelector("#settingsStatus");
      el.textContent = msg;
      setTimeout(() => el.textContent = "", 3000);
    }

    // ---------- Folder browser ----------
    async function browseTo(path) {
      const crumbs = document.querySelector("#browseCrumbs");
      const list = document.querySelector("#browserList");
      list.innerHTML = `<div style="padding:10px;color:var(--muted)">Loading…</div>`;
      try {
        const u = api("/api/settings/browse" + (path ? "?path=" + encodeURIComponent(path) : ""));
        const data = await (await fetch(u)).json();
        if (data.error) { list.innerHTML = `<div style="padding:10px">${escapeHTML(data.error)}</div>`; return; }
        browsedPath = data.path || "";
        renderCrumbs(data);
        document.querySelector("#selectedPath").textContent = browsedPath;
        if ((data.entries ?? []).length === 0) {
          list.innerHTML = `<div style="padding:10px;color:var(--muted)">No subfolders</div>`;
          return;
        }
        list.innerHTML = data.entries.map(e => `
          <button class="browse-row" data-path="${escapeHTML(e.path)}" data-action="browse">
            <span style="color:var(--accent);margin-right:8px">▸</span>${escapeHTML(e.name)}
          </button>`).join("");
      } catch (err) {
        list.innerHTML = `<div style="padding:10px">Browse failed</div>`;
      }
    }

    function renderCrumbs(data) {
      const el = document.querySelector("#browseCrumbs");
      if (!data.path) {
        el.innerHTML = `<span style="color:var(--muted)">Choose a starting point:</span>`;
        return;
      }
      const parts = data.path.split("/").filter(Boolean);
      let acc = "";
      let html = `<button class="crumb" data-path="/" data-action="browse">/</button> `;
      for (const seg of parts) {
        acc += "/" + seg;
        html += `<button class="crumb" data-path="${escapeHTML(acc)}" data-action="browse">${escapeHTML(seg)}</button> <span style="color:var(--muted)">/</span> `;
      }
      el.innerHTML = html;
    }

    function chooseBrowsed() {
      if (!browsedPath) return flashStatus("Navigate into a folder first");
      addLibraryRow();
    }
