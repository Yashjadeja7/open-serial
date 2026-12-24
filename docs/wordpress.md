# WordPress: your posts as a novel

You publish a story on your WordPress site, one post after another. With a small plugin, people can also follow it in any reading app: the next chapter arrives by itself, and their place is kept. Your site looks the same as before, and you go on writing posts the way you do now.

**[Download the plugin](https://yashjadeja7.github.io/open-serial/wordpress/open-serial.zip)**. It is free and sends nothing to anyone.

## Set it up

1. In WordPress, open **Plugins → Add New Plugin → Upload Plugin**, choose the file you downloaded, and activate it.
2. Open **Posts → Reading apps**.
3. Choose the category your chapters are in, say who the story is for, and press **Publish to reading apps**.

The page then tells you whether apps can open your novel, and what to do if they can't. **Open it in Serial Reader** shows it the way your readers will see it.

You need a site where you can add plugins, with WordPress 6.2 or newer. On other blogs, [two files do the same](publish-from-your-site.md).

## Tell your readers

They paste the address of your site into their reading app. That's all. If you'd rather give them a button, switch on *Add a link below each chapter* under **Cover, genres and more**.

## What apps get

| Your post | In reading apps |
|---|---|
| Published | A chapter. Its text, its pictures, its excerpt as the summary |
| Scheduled | Only its day, never its title. It comes out at the same moment as on your site. You can keep the day to yourself, too |
| With a password, or closed by a membership plugin | Its title, and a button that opens your page |
| Draft, private or in the bin | Nothing |
| Changed | The new text, the next time an app looks |

Share buttons, related posts, comments and advertisements stay on your site. Links in a chapter become plain words. Photos lose their hidden details, such as the place where they were taken.

**Would you rather have people read on your site?** Choose *On my website*. Apps then show the list of chapters and tell followers about new ones, and every chapter opens your page.

## Chapter numbers

The plugin reads them from your titles ("Chapter 12: The Bell", "12. The Bell", "第12話") and otherwise counts. Once a chapter has a number it keeps it, because readers' apps remember "finished up to 12".

In the box **Reading apps** beside each post you can say that it is a side story, an announcement, or not for apps, and give it a number of your own. A chapter you forgot, between 3 and 4, becomes 3.5.

## If something is wrong

| What you see | What to do |
|---|---|
| The page says apps can't open it | It says why, and mostly how to repair it. A "coming soon" page or a login for the whole site closes it for apps too |
| Chapters say *Only on your website* and shouldn't | The list of posts has a column **Reading apps** with the reason. Often a membership plugin or a shortcode hides part of the text |
| Pictures are missing | They have to be in your media library, as JPEG, PNG, WebP or GIF |
| A change doesn't show | Apps look again after a minute or more. If you use a service that keeps copies of your site, let it leave out addresses with `open-serial` in them |
| Two chapters have the same number | Change one in the box beside its post |

[The checker](https://yashjadeja7.github.io/open-serial/check/) goes through every detail. Still stuck? [Ask us](https://github.com/Yashjadeja7/open-serial/issues/new).

## If you stop

- **Take it out of reading apps** tells the apps that your novel is gone. Your posts stay, and you can put it back at the same address.
- **Switching the plugin off** keeps all its settings. Apps can't reach the novel meanwhile, and go on when it is back.
- **Deleting the plugin** deletes its settings too. A novel can't come back at the same place for its readers after that.

Changing the web address of your whole site? Read [how a novel moves](../spec/1-core.md#132-moving) first.

## What it doesn't do

- **Sell chapters in apps.** Your membership or shop plugin keeps selling on your site, and apps send people there. To sell inside apps you need an [author host](../host/README.md).
- **Volumes, a seal, comments beside paragraphs.** [The writing desk](https://writing-desk-iota.vercel.app/) can do the first two.
- **Update itself.** It isn't on wordpress.org yet. To update, download it again and upload it: WordPress asks whether to replace the old one, and your settings stay.
